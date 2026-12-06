'use strict';

const { makeError, codeForStatus } = require('./errors');
const { version } = require('../../../package.json');

const BASE = 'https://api.modrinth.com/v2';
const SEARCH_LIMIT = 20;
const INDEX_FOR_SORT = { relevance: 'relevance', downloads: 'downloads', popular: 'follows', updated: 'updated' };
const HEADERS = { 'User-Agent': `ModUpdateTracker/${version} (desktop app)` };

/**
 * @typedef {{source: 'modrinth', projectId: string, name: string, kind: 'mod'|'modpack', summary: string, iconUrl: string|null}} SearchResult
 * @typedef {{versionName: string, publishedAt: string, gameVersions: string[], channel: 'release'|'beta'|'alpha'}} LatestRelease
 * @typedef {(url: string, init?: {headers?: object}) => Promise<{ok: boolean, status: number, json(): Promise<any>}>} FetchFn
 */

/**
 * GET a URL and parse JSON, translating failures into coded errors.
 * @param {string} url
 * @param {FetchFn} fetchFn
 * @returns {Promise<any>}
 */
async function getJson(url, fetchFn) {
  let res;
  try {
    res = await fetchFn(url, { headers: HEADERS });
  } catch (e) {
    throw makeError('NETWORK', e && e.message);
  }
  if (!res.ok) throw makeError(codeForStatus(res.status), `HTTP ${res.status}`);
  try {
    return await res.json();
  } catch (e) {
    const timedOut = e && (e.name === 'TimeoutError' || e.name === 'AbortError');
    throw makeError(timedOut ? 'NETWORK' : 'UNKNOWN', e && e.message);
  }
}

/**
 * Search Modrinth projects.
 * @param {string} query
 * @param {'mod'|'modpack'} kind
 * @param {FetchFn} fetchFn
 * @param {'relevance'|'downloads'|'popular'|'updated'} [sort]
 * @returns {Promise<SearchResult[]>}
 */
async function search(query, kind, fetchFn, sort = 'relevance') {
  const text = typeof query === 'string' ? query.trim() : '';
  const index = INDEX_FOR_SORT[sort] || 'relevance';
  // Without a sort, an empty query has nothing to rank; with one it lists the top projects.
  if (text === '' && index === 'relevance') return [];
  const facets = JSON.stringify([[`project_type:${kind}`]]);
  const url = `${BASE}/search?query=${encodeURIComponent(text)}&facets=${encodeURIComponent(facets)}&index=${index}&limit=${SEARCH_LIMIT}`;
  const body = await getJson(url, fetchFn);
  const hits = Array.isArray(body && body.hits) ? body.hits : [];
  return hits.map((h) => ({
    source: 'modrinth',
    projectId: h.project_id,
    name: h.title,
    kind,
    summary: h.description || '',
    iconUrl: h.icon_url || null,
    downloads: Number.isFinite(h.downloads) ? h.downloads : null,
  }));
}

const HISTORY_LIMIT = 50;

function toRelease(v) {
  const channel = v.version_type === 'beta' || v.version_type === 'alpha' ? v.version_type : 'release';
  return {
    versionName: v.version_number || v.name,
    publishedAt: v.date_published,
    gameVersions: Array.isArray(v.game_versions) ? v.game_versions : [],
    channel,
  };
}

/**
 * Fetch every version of a project, newest first. Versions without a parsable date are skipped.
 * @param {string} projectId
 * @param {FetchFn} fetchFn
 * @returns {Promise<LatestRelease[]>}
 */
async function fetchReleases(projectId, fetchFn) {
  const body = await getJson(`${BASE}/project/${encodeURIComponent(projectId)}/version`, fetchFn);
  if (!Array.isArray(body)) return [];
  return body
    .map((v, index) => ({ v, index, t: Date.parse(v && v.date_published) }))
    .filter((x) => !Number.isNaN(x.t))
    .sort((a, b) => b.t - a.t || a.index - b.index)
    .map((x) => toRelease(x.v));
}

/**
 * Get the most recently published version of a project.
 * @param {string} projectId
 * @param {FetchFn} fetchFn
 * @returns {Promise<LatestRelease|null>}
 */
async function getLatest(projectId, fetchFn) {
  const releases = await fetchReleases(projectId, fetchFn);
  return releases[0] || null;
}

/**
 * Latest release, release history, popularity stats and page link of a project.
 * Stats are optional extras: if only the stats request fails, they are null.
 * @param {string} projectId
 * @param {FetchFn} fetchFn
 * @returns {Promise<{latest: LatestRelease|null, history: LatestRelease[], stats: {downloads: number, followers: number}|null, url: string}>}
 */
async function getInfo(projectId, fetchFn) {
  // Sequential on purpose: keeps the refresh worker pool's request limit honest.
  const releases = await fetchReleases(projectId, fetchFn);
  const project = await getJson(`${BASE}/project/${encodeURIComponent(projectId)}`, fetchFn).catch(() => null);
  const downloads = project && project.downloads;
  const followers = project && project.followers;
  const stats =
    Number.isFinite(downloads) && Number.isFinite(followers) ? { downloads, followers } : null;
  return {
    latest: releases[0] || null,
    history: releases.slice(0, HISTORY_LIMIT),
    stats,
    url: `https://modrinth.com/project/${encodeURIComponent(projectId)}`,
  };
}

module.exports = { search, getLatest, getInfo };
