'use strict';

const { makeError, codeForStatus } = require('./errors');
const { version } = require('../../../package.json');

const BASE = 'https://api.modrinth.com/v2';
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
 * @returns {Promise<SearchResult[]>}
 */
async function search(query, kind, fetchFn) {
  if (typeof query !== 'string' || query.trim() === '') return [];
  const facets = JSON.stringify([[`project_type:${kind}`]]);
  const url = `${BASE}/search?query=${encodeURIComponent(query)}&facets=${encodeURIComponent(facets)}&limit=10`;
  const body = await getJson(url, fetchFn);
  const hits = Array.isArray(body && body.hits) ? body.hits : [];
  return hits.map((h) => ({
    source: 'modrinth',
    projectId: h.project_id,
    name: h.title,
    kind,
    summary: h.description || '',
    iconUrl: h.icon_url || null,
  }));
}

/**
 * Get the most recently published version of a project.
 * @param {string} projectId
 * @param {FetchFn} fetchFn
 * @returns {Promise<LatestRelease|null>}
 */
async function getLatest(projectId, fetchFn) {
  const body = await getJson(`${BASE}/project/${encodeURIComponent(projectId)}/version`, fetchFn);
  if (!Array.isArray(body)) return null;
  let best = null;
  let bestTime = -Infinity;
  for (const v of body) {
    const t = Date.parse(v && v.date_published);
    if (Number.isNaN(t)) continue;
    if (t > bestTime) {
      best = v;
      bestTime = t;
    }
  }
  if (!best) return null;
  const channel = best.version_type === 'beta' || best.version_type === 'alpha' ? best.version_type : 'release';
  return {
    versionName: best.version_number || best.name,
    publishedAt: best.date_published,
    gameVersions: Array.isArray(best.game_versions) ? best.game_versions : [],
    channel,
  };
}

module.exports = { search, getLatest };
