'use strict';

const { makeError, codeForStatus } = require('./errors');
const { compatOf } = require('./text');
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
async function getJson(url, fetchFn, init = {}) {
  let res;
  try {
    res = await fetchFn(url, { ...init, headers: { ...HEADERS, ...init.headers } });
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
 * @param {number} [offset] number of results to skip (paging)
 * @returns {Promise<SearchResult[]>}
 */
async function search(query, kind, fetchFn, sort = 'relevance', offset = 0, limit = SEARCH_LIMIT) {
  const text = typeof query === 'string' ? query.trim() : '';
  const index = INDEX_FOR_SORT[sort] || 'relevance';
  // Without a sort, an empty query has nothing to rank; with one it lists the top projects.
  if (text === '' && index === 'relevance') return [];
  const facets = JSON.stringify([[`project_type:${kind}`]]);
  const url = `${BASE}/search?query=${encodeURIComponent(text)}&facets=${encodeURIComponent(facets)}&index=${index}&limit=${limit}&offset=${offset}`;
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
  const dependencies = Array.isArray(v.dependencies) ? v.dependencies : [];
  return {
    id: v.id || null,
    versionName: v.version_number || v.name,
    publishedAt: v.date_published,
    gameVersions: Array.isArray(v.game_versions) ? v.game_versions : [],
    channel,
    loaders: Array.isArray(v.loaders) ? v.loaders : [],
    requires: dependencies.filter((d) => d && d.dependency_type === 'required' && d.project_id).map((d) => d.project_id),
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

// The newest releases, plus the newest stable build of every Minecraft version and loader
// that would fall outside them: projects that publish many betas would otherwise lose
// the stable update of an installed mod.
function trimHistory(releases) {
  const seen = new Set();
  return releases.filter((r, index) => {
    if (r.channel !== 'release') return index < HISTORY_LIMIT;
    const fresh = compatOf([r]).filter((pair) => !seen.has(pair));
    for (const pair of fresh) seen.add(pair);
    return index < HISTORY_LIMIT || fresh.length > 0;
  });
}

/**
 * Latest release, release history, popularity stats and page link of a project.
 * Stats are optional extras: if only the stats request fails, they are null.
 * @param {string} projectId
 * @param {FetchFn} fetchFn
 * @param {{downloads: number, followers: number}} [known] stats already fetched in bulk
 * @returns {Promise<{latest: LatestRelease|null, history: LatestRelease[], stats: {downloads: number, followers: number}|null, url: string}>}
 */
async function getInfo(projectId, fetchFn, known) {
  // Sequential on purpose: keeps the refresh worker pool's request limit honest.
  const releases = await fetchReleases(projectId, fetchFn);
  const project = known || await getJson(`${BASE}/project/${encodeURIComponent(projectId)}`, fetchFn).catch(() => null);
  const downloads = project && project.downloads;
  const followers = project && project.followers;
  const stats =
    Number.isFinite(downloads) && Number.isFinite(followers) ? { downloads, followers } : null;
  return {
    latest: releases[0] || null,
    history: trimHistory(releases),
    compat: compatOf(releases),
    stats,
    url: `https://modrinth.com/project/${encodeURIComponent(projectId)}`,
  };
}

/**
 * Changelog text (Markdown) of one version.
 * @param {string} versionId
 * @param {FetchFn} fetchFn
 * @returns {Promise<string>}
 */
async function getChangelog(versionId, fetchFn) {
  const body = await getJson(`${BASE}/version/${encodeURIComponent(versionId)}`, fetchFn);
  return (body && typeof body.changelog === 'string' && body.changelog) || '';
}

/**
 * Names, types and icons of several projects.
 * @param {string[]} ids
 * @param {FetchFn} fetchFn
 * @returns {Promise<{projectId: string, name: string, kind: 'mod'|'modpack', iconUrl: string|null}[]>}
 */
async function getProjects(ids, fetchFn) {
  const out = [];
  for (let i = 0; i < ids.length; i += 100) {
    const chunk = encodeURIComponent(JSON.stringify(ids.slice(i, i + 100)));
    const body = await getJson(`${BASE}/projects?ids=${chunk}`, fetchFn);
    for (const p of Array.isArray(body) ? body : []) {
      out.push({
        projectId: p.id,
        name: p.title,
        kind: p.project_type === 'modpack' ? 'modpack' : 'mod',
        iconUrl: p.icon_url || null,
      });
    }
  }
  return out;
}

/**
 * Download and follower counts of several projects, 100 per request.
 * @param {string[]} ids
 * @param {FetchFn} fetchFn
 * @returns {Promise<Map<string, {downloads: number, followers: number}>>}
 */
async function getStats(ids, fetchFn) {
  const stats = new Map();
  for (let i = 0; i < ids.length; i += 100) {
    const chunk = encodeURIComponent(JSON.stringify(ids.slice(i, i + 100)));
    const body = await getJson(`${BASE}/projects?ids=${chunk}`, fetchFn);
    for (const p of Array.isArray(body) ? body : []) stats.set(p.id, { downloads: p.downloads, followers: p.followers });
  }
  return stats;
}

/**
 * What the newest version of a modpack ships: Modrinth projects plus loose files.
 * @param {string} projectId
 * @param {FetchFn} fetchFn
 * @returns {Promise<{projectIds: string[], files: string[]}>}
 */
async function getContents(projectId, fetchFn) {
  const body = await getJson(`${BASE}/project/${encodeURIComponent(projectId)}/version`, fetchFn);
  const newest = (Array.isArray(body) ? body : [])
    .filter((v) => !Number.isNaN(Date.parse(v && v.date_published)))
    .sort((a, b) => Date.parse(b.date_published) - Date.parse(a.date_published))[0];
  const deps = newest && Array.isArray(newest.dependencies) ? newest.dependencies : [];
  const embedded = deps.filter((d) => d && d.dependency_type === 'embedded');
  return {
    projectIds: Array.from(new Set(embedded.filter((d) => d.project_id).map((d) => d.project_id))),
    files: embedded.filter((d) => !d.project_id && d.file_name).map((d) => d.file_name),
  };
}

/**
 * Identify installed files by their SHA-1. Unknown hashes are absent from the result.
 * @param {string[]} hashes
 * @param {FetchFn} fetchFn
 * @returns {Promise<Map<string, {projectId: string, versionId: string, versionName: string, publishedAt: string, gameVersions: string[], loaders: string[]}>>}
 */
async function lookupHashes(hashes, fetchFn) {
  const found = new Map();
  for (let i = 0; i < hashes.length; i += 100) {
    const body = await getJson(`${BASE}/version_files`, fetchFn, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ hashes: hashes.slice(i, i + 100), algorithm: 'sha1' }),
    });
    for (const [hash, v] of Object.entries(body && typeof body === 'object' ? body : {})) {
      if (!v || !v.project_id) continue;
      const r = toRelease(v);
      found.set(hash, {
        projectId: v.project_id,
        versionId: v.id,
        versionName: r.versionName,
        publishedAt: r.publishedAt,
        gameVersions: r.gameVersions,
        loaders: r.loaders,
        channel: r.channel,
      });
    }
  }
  return found;
}

/**
 * The main file of one version.
 * @param {string} versionId
 * @param {FetchFn} fetchFn
 * @returns {Promise<{url: string|null, fileName: string|null, sha1: string|null}>}
 */
async function getDownload(versionId, fetchFn) {
  const body = await getJson(`${BASE}/version/${encodeURIComponent(versionId)}`, fetchFn);
  const files = Array.isArray(body && body.files) ? body.files : [];
  const file = files.find((f) => f && f.primary) || files[0] || {};
  return { url: file.url || null, fileName: file.filename || null, sha1: (file.hashes && file.hashes.sha1) || null };
}

const toCreator = (u) => ({ source: 'modrinth', creatorId: u.id, name: u.username, iconUrl: u.avatar_url || null });

/** The team members of a project. */
async function getMembers(projectId, fetchFn) {
  const body = await getJson(`${BASE}/project/${encodeURIComponent(projectId)}/members`, fetchFn);
  return (Array.isArray(body) ? body : []).filter((m) => m && m.user).map((m) => toCreator(m.user));
}

/** The user with exactly this username (case does not matter), or none. */
async function findUser(name, fetchFn) {
  const username = String(name || '').trim();
  if (!/^[\w.-]{1,64}$/.test(username)) return [];
  try {
    return [toCreator(await getJson(`${BASE}/user/${encodeURIComponent(username)}`, fetchFn))];
  } catch (err) {
    if (err.code === 'NOT_FOUND') return [];
    throw err;
  }
}

/**
 * A user's mods and modpacks. A project's own "updated" date is not used: the date of its
 * newest version only moves on a release.
 */
async function getUserProjects(userId, fetchFn, limit) {
  const body = await getJson(`${BASE}/user/${encodeURIComponent(userId)}/projects`, fetchFn);
  const newest = (p) => Array.isArray(p.versions) && p.versions[p.versions.length - 1];
  const wanted = (Array.isArray(body) ? body : [])
    .filter((p) => (p.project_type === 'mod' || p.project_type === 'modpack') && newest(p))
    .sort((a, b) => String(b.updated).localeCompare(String(a.updated)))
    .slice(0, limit);
  if (!wanted.length) return [];
  const versions = await getJson(`${BASE}/versions?ids=${encodeURIComponent(JSON.stringify(wanted.map(newest)))}`, fetchFn);
  const dates = new Map((Array.isArray(versions) ? versions : []).map((v) => [v.id, v.date_published]));
  return wanted.map((p) => ({
    projectId: p.id,
    name: p.title,
    kind: p.project_type,
    iconUrl: p.icon_url || null,
    url: `https://modrinth.com/${p.project_type}/${p.slug || p.id}`,
    updatedAt: dates.get(newest(p)) || p.updated,
    createdAt: p.published,
    downloads: p.downloads,
  }));
}

module.exports = { search, getLatest, getInfo, getChangelog, getProjects, getStats, getContents, lookupHashes, getDownload, getMembers, findUser, getUserProjects };
