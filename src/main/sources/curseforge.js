'use strict';

const { makeError, codeForStatus } = require('./errors');

const BASE = 'https://api.curseforge.com/v1';
// Minecraft game id and class ids. Confirmed via the CurseForge SDK constants
// (GameIDMinecraft=432, ClassIDMods=6, ClassIDModpacks=4471); the official REST docs
// do not list the numbers. Not verifiable live without an API key.
const MINECRAFT_GAME_ID = 432;
const CLASS_ID_MODS = 6;
const CLASS_ID_MODPACKS = 4471;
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
async function getJson(url, apiKey, fetchFn) {
  let res;
  try {
    res = await fetchFn(url, { headers: { 'x-api-key': apiKey, Accept: 'application/json' } });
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
 * @returns {Promise<SearchResult[]>}
 */
async function search(query, kind, apiKey, fetchFn) {
  if (typeof query !== 'string' || query.trim() === '') return [];
  const key = requireKey(apiKey);
  const classId = kind === 'modpack' ? CLASS_ID_MODPACKS : CLASS_ID_MODS;
  const url = `${BASE}/mods/search?gameId=${MINECRAFT_GAME_ID}&classId=${classId}&searchFilter=${encodeURIComponent(query)}&pageSize=10`;
  const body = await getJson(url, key, fetchFn);
  const hits = Array.isArray(body && body.data) ? body.data : [];
  return hits.map((h) => ({
    source: 'curseforge',
    projectId: String(h.id),
    name: h.name,
    kind,
    summary: h.summary || '',
    iconUrl: (h.logo && h.logo.thumbnailUrl) || null,
  }));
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
  const files = body && body.data && body.data.latestFiles;
  if (!Array.isArray(files)) return null;
  let best = null;
  let bestTime = -Infinity;
  for (const f of files) {
    const t = Date.parse(f && f.fileDate);
    if (Number.isNaN(t)) continue;
    if (t > bestTime) {
      best = f;
      bestTime = t;
    }
  }
  if (!best) return null;
  const channel = best.releaseType === 2 ? 'beta' : best.releaseType === 3 ? 'alpha' : 'release';
  const versions = Array.isArray(best.gameVersions) ? best.gameVersions : [];
  return {
    versionName: best.displayName || best.fileName,
    publishedAt: best.fileDate,
    gameVersions: versions.filter((v) => typeof v === 'string' && MC_VERSION.test(v)),
    channel,
  };
}

module.exports = { search, getLatest };
