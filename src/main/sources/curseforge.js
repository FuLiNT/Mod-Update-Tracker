'use strict';

const { makeError, codeForStatus } = require('./errors');
const { htmlToText, compatOf } = require('./text');

const BASE = 'https://api.curseforge.com/v1';
// Minecraft game id and class ids. Confirmed via the CurseForge SDK constants
// (GameIDMinecraft=432, ClassIDMods=6, ClassIDModpacks=4471); the official REST docs
// do not list the numbers. Not verifiable live without an API key.
const MINECRAFT_GAME_ID = 432;
const CLASS_ID_MODS = 6;
const CLASS_ID_MODPACKS = 4471;
const SEARCH_LIMIT = 20;
// ModsSearchSortField numbers (docs list 1-12 without names; these come from third-party SDKs):
// 2 = popularity, 3 = last updated, 6 = total downloads.
const SORT_FIELD = { downloads: 6, popular: 2, updated: 3 };
const LOADER = /^(forge|fabric|neoforge|quilt)$/i;
const MC_VERSION = /^\d+\.\d+(\.\d+)?$/;

/**
 * @typedef {{source: 'curseforge', projectId: string, name: string, kind: 'mod'|'modpack', summary: string, iconUrl: string|null}} SearchResult
 * @typedef {{versionName: string, publishedAt: string, gameVersions: string[], channel: 'release'|'beta'|'alpha'}} LatestRelease
 * @typedef {(url: string, init?: {headers?: object}) => Promise<{ok: boolean, status: number, json(): Promise<any>}>} FetchFn
 */

/**
 * @param {any} apiKey
 * @returns {string}
 */
function requireKey(apiKey) {
  if (typeof apiKey !== 'string' || apiKey.trim() === '') throw makeError('NO_API_KEY');
  return apiKey.trim();
}

/**
 * GET a URL with the API key and parse JSON, translating failures into coded errors.
 * @param {string} url
 * @param {string} apiKey
 * @param {FetchFn} fetchFn
 * @returns {Promise<any>}
 */
async function getJson(url, apiKey, fetchFn, init = {}) {
  let res;
  try {
    res = await fetchFn(url, { ...init, headers: { 'x-api-key': apiKey, Accept: 'application/json', ...init.headers } });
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
 * Search CurseForge Minecraft projects.
 * @param {string} query
 * @param {'mod'|'modpack'} kind
 * @param {string} apiKey
 * @param {FetchFn} fetchFn
 * @param {'relevance'|'downloads'|'popular'|'updated'} [sort]
 * @param {number} [offset] number of results to skip (paging)
 * @returns {Promise<SearchResult[]>}
 */
async function search(query, kind, apiKey, fetchFn, sort = 'relevance', offset = 0, limit = SEARCH_LIMIT, gameId = MINECRAFT_GAME_ID) {
  const text = typeof query === 'string' ? query.trim() : '';
  const sortField = SORT_FIELD[sort];
  if (text === '' && !sortField) return [];
  const key = requireKey(apiKey);
  // Classes are a Minecraft split; other games are searched whole.
  const classId = kind === 'modpack' ? CLASS_ID_MODPACKS : CLASS_ID_MODS;
  const inClass = gameId === MINECRAFT_GAME_ID ? `&classId=${classId}` : '';
  let url = `${BASE}/mods/search?gameId=${gameId}${inClass}&pageSize=${limit}&index=${offset}`;
  if (text) url += `&searchFilter=${encodeURIComponent(text)}`;
  if (sortField) url += `&sortField=${sortField}&sortOrder=desc`;
  const body = await getJson(url, key, fetchFn);
  const hits = Array.isArray(body && body.data) ? body.data : [];
  const results = hits.map((h) => ({
    source: 'curseforge',
    projectId: String(h.id),
    name: h.name,
    kind,
    summary: h.summary || '',
    iconUrl: (h.logo && h.logo.thumbnailUrl) || null,
    downloads: Number.isFinite(h.downloadCount) ? h.downloadCount : null,
  }));
  // The API's own order puts projects that merely mention the text above the project
  // named by it, so for a plain text search float name matches to the top.
  return sortField ? results : rankByName(text, results);
}

/**
 * Stable sort: exact name match, then name starts with, then name contains, then the rest.
 * @param {string} query
 * @param {SearchResult[]} results
 * @returns {SearchResult[]}
 */
function rankByName(query, results) {
  const q = query.toLowerCase();
  const score = (r) => {
    const name = String(r.name || '').toLowerCase();
    if (name === q) return 0;
    if (name.startsWith(q)) return 1;
    return name.includes(q) ? 2 : 3;
  };
  return results
    .map((r, index) => ({ r, index, s: score(r) }))
    .sort((a, b) => a.s - b.s || a.index - b.index)
    .map((x) => x.r);
}

const HISTORY_LIMIT = 50;

function toRelease(f) {
  const channel = f.releaseType === 2 ? 'beta' : f.releaseType === 3 ? 'alpha' : 'release';
  const versions = Array.isArray(f.gameVersions) ? f.gameVersions : [];
  const dependencies = Array.isArray(f.dependencies) ? f.dependencies : [];
  return {
    id: f.id === undefined || f.id === null ? null : String(f.id),
    versionName: f.displayName || f.fileName,
    publishedAt: f.fileDate,
    gameVersions: versions.filter((v) => typeof v === 'string' && MC_VERSION.test(v)),
    channel,
    // CurseForge mixes loader names into gameVersions.
    loaders: versions.filter((v) => typeof v === 'string' && LOADER.test(v)).map((v) => v.toLowerCase()),
    // relationType 3 = required dependency.
    requires: dependencies.filter((d) => d && d.relationType === 3).map((d) => String(d.modId)),
  };
}

/**
 * Files of a mod object, newest first. Files without a parsable date are skipped.
 * @param {any} mod
 * @returns {LatestRelease[]}
 */
function releasesOf(mod) {
  const files = mod && mod.latestFiles;
  if (!Array.isArray(files)) return [];
  return files
    .map((f, index) => ({ f, index, t: Date.parse(f && f.fileDate) }))
    .filter((x) => !Number.isNaN(x.t))
    .sort((a, b) => b.t - a.t || a.index - b.index)
    .map((x) => toRelease(x.f));
}

/**
 * Get the most recently published file of a project.
 * @param {string} projectId
 * @param {string} apiKey
 * @param {FetchFn} fetchFn
 * @returns {Promise<LatestRelease|null>}
 */
async function getLatest(projectId, apiKey, fetchFn) {
  const key = requireKey(apiKey);
  const body = await getJson(`${BASE}/mods/${encodeURIComponent(projectId)}`, key, fetchFn);
  return releasesOf(body && body.data)[0] || null;
}

/**
 * Latest release, recent file history, popularity stats and page link of a project.
 * History is limited to the files CurseForge lists as the project's latest files.
 * @param {string} projectId
 * @param {string} apiKey
 * @param {FetchFn} fetchFn
 * @returns {Promise<{latest: LatestRelease|null, history: LatestRelease[], stats: {downloads: number, likes: number}|null, url: string|null}>}
 */
async function getInfo(projectId, apiKey, fetchFn) {
  const key = requireKey(apiKey);
  const body = await getJson(`${BASE}/mods/${encodeURIComponent(projectId)}`, key, fetchFn);
  const mod = body && body.data;
  const releases = releasesOf(mod);
  const downloads = mod && mod.downloadCount;
  const likes = mod && mod.thumbsUpCount;
  const url = mod && mod.links && mod.links.websiteUrl;
  return {
    latest: releases[0] || null,
    history: releases.slice(0, HISTORY_LIMIT),
    compat: compatOf(releases),
    stats: Number.isFinite(downloads) && Number.isFinite(likes) ? { downloads, likes } : null,
    url: typeof url === 'string' && url.startsWith('https://') ? url : null,
  };
}

/**
 * Changelog of one file, as plain text.
 * @param {string} projectId
 * @param {string} fileId
 * @param {string} apiKey
 * @param {FetchFn} fetchFn
 * @returns {Promise<string>}
 */
async function getChangelog(projectId, fileId, apiKey, fetchFn) {
  const key = requireKey(apiKey);
  const url = `${BASE}/mods/${encodeURIComponent(projectId)}/files/${encodeURIComponent(fileId)}/changelog`;
  const body = await getJson(url, key, fetchFn);
  return htmlToText(body && body.data);
}

/**
 * Names and icons of several projects.
 * @param {string[]} ids
 * @param {string} apiKey
 * @param {FetchFn} fetchFn
 */
async function getProjects(ids, apiKey, fetchFn) {
  const key = requireKey(apiKey);
  const body = await getJson(`${BASE}/mods`, key, fetchFn, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ modIds: ids.map(Number).filter(Number.isInteger) }),
  });
  return (Array.isArray(body && body.data) ? body.data : []).map((m) => ({
    projectId: String(m.id),
    name: m.name,
    kind: m.classId === CLASS_ID_MODPACKS ? 'modpack' : 'mod',
    iconUrl: (m.logo && m.logo.thumbnailUrl) || null,
  }));
}

/**
 * Identify installed files by CurseForge fingerprint. Unknown ones are absent from the result.
 * @param {number[]} prints
 * @param {string} apiKey
 * @param {FetchFn} fetchFn
 */
async function matchFingerprints(prints, apiKey, fetchFn) {
  const key = requireKey(apiKey);
  const found = new Map();
  if (prints.length === 0) return found;
  const body = await getJson(`${BASE}/fingerprints/${MINECRAFT_GAME_ID}`, key, fetchFn, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fingerprints: prints }),
  });
  const matches = body && body.data && body.data.exactMatches;
  for (const match of Array.isArray(matches) ? matches : []) {
    const file = match && match.file;
    if (!file || !file.modId) continue;
    const r = toRelease(file);
    found.set(file.fileFingerprint, {
      projectId: String(file.modId),
      versionName: r.versionName,
      publishedAt: r.publishedAt,
      gameVersions: r.gameVersions,
      loaders: r.loaders,
      channel: r.channel,
    });
  }
  return found;
}

/**
 * Download details of one file. `url` is null when the author blocks third-party downloads.
 * @param {string} projectId
 * @param {string} fileId
 * @param {string} apiKey
 * @param {FetchFn} fetchFn
 */
async function getDownload(projectId, fileId, apiKey, fetchFn) {
  const key = requireKey(apiKey);
  const url = `${BASE}/mods/${encodeURIComponent(projectId)}/files/${encodeURIComponent(fileId)}`;
  const body = await getJson(url, key, fetchFn);
  const file = (body && body.data) || {};
  const sha1 = (Array.isArray(file.hashes) ? file.hashes : []).find((h) => h && h.algo === 1);
  return { url: file.downloadUrl || null, fileName: file.fileName || null, sha1: sha1 ? sha1.value : null };
}

const MOD_CLASS = 6;
const PACK_CLASS = 4471;
const toCreator = (a) => ({ source: 'curseforge', creatorId: String(a.id), name: a.name, iconUrl: a.avatarUrl || null });

/** The authors of a mod. */
async function getAuthors(projectId, apiKey, fetchFn) {
  const body = await getJson(`${BASE}/mods/${encodeURIComponent(projectId)}`, apiKey, fetchFn);
  return ((body && body.data && body.data.authors) || []).map(toCreator);
}

/**
 * Authors whose name contains the text. CurseForge has no search for people, so they are
 * picked out of the mods its text search returns.
 */
async function findAuthors(name, apiKey, fetchFn, gameId = MINECRAFT_GAME_ID) {
  const text = String(name || '').trim().toLowerCase();
  if (!text) return [];
  const params = new URLSearchParams({ gameId: String(gameId), searchFilter: text, sortField: '6', sortOrder: 'desc', pageSize: '50' });
  const body = await getJson(`${BASE}/mods/search?${params}`, apiKey, fetchFn);
  const found = new Map();
  for (const mod of (body && body.data) || []) {
    for (const author of mod.authors || []) {
      if (String(author.name).toLowerCase().includes(text)) found.set(author.id, toCreator(author));
    }
  }
  return Array.from(found.values()).slice(0, 10);
}

/** An author's mods and modpacks, most recently updated first. */
async function getAuthorMods(authorId, apiKey, fetchFn, limit, gameId = MINECRAFT_GAME_ID) {
  const params = new URLSearchParams({ gameId: String(gameId), authorId, sortField: '3', sortOrder: 'desc', pageSize: String(limit) });
  const body = await getJson(`${BASE}/mods/search?${params}`, apiKey, fetchFn);
  return ((body && body.data) || [])
    .filter((m) => gameId !== MINECRAFT_GAME_ID || m.classId === MOD_CLASS || m.classId === PACK_CLASS)
    .map((m) => ({
      projectId: String(m.id),
      name: m.name,
      kind: m.classId === PACK_CLASS ? 'modpack' : 'mod',
      iconUrl: (m.logo && m.logo.thumbnailUrl) || null,
      url: (m.links && m.links.websiteUrl) || null,
      updatedAt: m.dateReleased,
      createdAt: m.dateCreated,
      downloads: m.downloadCount,
    }));
}

module.exports = { search, getLatest, getInfo, getChangelog, getProjects, matchFingerprints, getDownload, getAuthors, findAuthors, getAuthorMods };
