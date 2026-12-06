'use strict';

const modrinth = require('./modrinth');
const curseforge = require('./curseforge');
const { makeError } = require('./errors');

/**
 * @typedef {{source: string, projectId: string, name: string, kind: 'mod'|'modpack', summary: string, iconUrl: string|null}} SearchResult
 * @typedef {{versionName: string, publishedAt: string, gameVersions: string[], channel: 'release'|'beta'|'alpha'}} LatestRelease
 * @typedef {{language: string, curseforgeApiKey: string}} Settings
 * @typedef {(url: string, init?: {headers?: object}) => Promise<{ok: boolean, status: number, json(): Promise<any>}>} FetchFn
 */

/**
 * @param {string} source
 * @returns {never}
 */
function unknownSource(source) {
  throw makeError('UNKNOWN', `Unknown source: ${source}`);
}

/**
 * Search a source.
 * @param {string} source 'modrinth' | 'curseforge'
 * @param {string} query
 * @param {'mod'|'modpack'} kind
 * @param {Settings} settings
 * @param {FetchFn} fetchFn
 * @param {'relevance'|'downloads'|'popular'|'updated'} [sort]
 * @returns {Promise<SearchResult[]>}
 */
async function search(source, query, kind, settings, fetchFn, sort = 'relevance') {
  if (source === 'modrinth') return modrinth.search(query, kind, fetchFn, sort);
  if (source === 'curseforge') return curseforge.search(query, kind, settings && settings.curseforgeApiKey, fetchFn, sort);
  return unknownSource(source);
}

/**
 * Get the latest release of a project on a source.
 * @param {string} source 'modrinth' | 'curseforge'
 * @param {string} projectId
 * @param {Settings} settings
 * @param {FetchFn} fetchFn
 * @returns {Promise<LatestRelease|null>}
 */
async function getLatest(source, projectId, settings, fetchFn) {
  if (source === 'modrinth') return modrinth.getLatest(projectId, fetchFn);
  if (source === 'curseforge') return curseforge.getLatest(projectId, settings && settings.curseforgeApiKey, fetchFn);
  return unknownSource(source);
}

/**
 * Latest release, history, stats and page link of a project on a source.
 * @param {string} source 'modrinth' | 'curseforge'
 * @param {string} projectId
 * @param {Settings} settings
 * @param {FetchFn} fetchFn
 */
async function getInfo(source, projectId, settings, fetchFn) {
  if (source === 'modrinth') return modrinth.getInfo(projectId, fetchFn);
  if (source === 'curseforge') return curseforge.getInfo(projectId, settings && settings.curseforgeApiKey, fetchFn);
  return unknownSource(source);
}

module.exports = { search, getLatest, getInfo };
