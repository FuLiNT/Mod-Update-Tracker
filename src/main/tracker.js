'use strict';

const sources = require('./sources');
const modrinth = require('./sources/modrinth');
const steam = require('./sources/steam');

/**
 * @typedef {import('./sources').SearchResult} SearchResult
 * @typedef {import('./sources').LatestRelease} LatestRelease
 * @typedef {{id: string, source: string, projectId: string, name: string, kind: 'mod'|'modpack', iconUrl: string|null, latest: LatestRelease|null, history: LatestRelease[], stats: object|null, url: string|null, isNew: boolean, note: string, error: string|null, checkedAt: string|null}} TrackedEntry
 */

const KNOWN_CODES = new Set(['NETWORK', 'NOT_FOUND', 'NO_API_KEY', 'INVALID_KEY', 'RATE_LIMITED', 'UNKNOWN']);

/**
 * @param {any} err
 * @returns {string}
 */
function codeOf(err) {
  const code = err && typeof err === 'object' ? err.code : undefined;
  return KNOWN_CODES.has(code) ? code : 'UNKNOWN';
}

/**
 * Build a tracked entry from a search result.
 * @param {SearchResult} result
 * @returns {TrackedEntry}
 */
function entryFromResult(result) {
  return {
    id: `${result.source}:${result.projectId}`,
    source: result.source,
    projectId: result.projectId,
    name: result.name,
    kind: result.kind,
    iconUrl: result.iconUrl || null,
    latest: null,
    history: [],
    compat: [],
    stats: null,
    url: null,
    isNew: false,
    note: '',
    error: null,
    checkedAt: null,
  };
}

/**
 * Refresh every entry. Returns new entry objects in input order; input is not mutated.
 * One failing entry never stops the others.
 * @param {TrackedEntry[]} entries
 * @param {{language: string, curseforgeApiKey: string}} settings
 * @param {import('./sources').FetchFn} fetchFn
 * @param {Date} now
 * @param {number} [concurrency]
 * @returns {Promise<TrackedEntry[]>}
 */
async function refreshAll(entries, settings, fetchFn, now, concurrency = 4) {
  const limit = Math.max(1, Math.floor(Number(concurrency)) || 1);
  const results = new Array(entries.length);
  let next = 0;

  // One bulk request covers Modrinth's counts and Steam's whole details, keeping big
  // lists inside the rate limits. If it fails, each entry asks for its own.
  async function bulk(source, load) {
    const ids = entries.filter((e) => e.source === source).map((e) => e.projectId);
    return ids.length > 1 ? load(ids, fetchFn).catch(() => new Map()) : new Map();
  }
  const known = { modrinth: await bulk('modrinth', modrinth.getStats), steam: await bulk('steam', steam.getDetails) };

  async function worker() {
    while (next < entries.length) {
      const i = next;
      next += 1;
      const entry = entries[i];
      try {
        const found = known[entry.source] && known[entry.source].get(entry.projectId);
        const info = await sources.getInfo(entry.source, entry.projectId, settings, fetchFn, found, entry.kind);
        results[i] = {
          ...entry,
          latest: info.latest,
          history: info.history,
          compat: info.compat,
          stats: info.stats,
          url: info.url || entry.url || null,
          error: null,
          checkedAt: now.toISOString(),
        };
      } catch (err) {
        results[i] = { ...entry, error: codeOf(err) };
      }
    }
  }

  const workers = [];
  for (let w = 0; w < Math.min(limit, entries.length); w += 1) workers.push(worker());
  await Promise.all(workers);
  return results;
}

/**
 * Sort entries. 'latest-desc': newest release first; no/unparsable release last; stable.
 * @param {TrackedEntry[]} entries
 * @param {'latest-desc'} [order]
 * @returns {TrackedEntry[]}
 */
function sortEntries(entries, order = 'latest-desc') {
  const keyed = entries.map((entry, index) => {
    const t = entry.latest ? Date.parse(entry.latest.publishedAt) : NaN;
    return { entry, index, t };
  });
  if (order === 'latest-desc') {
    keyed.sort((a, b) => {
      const an = Number.isNaN(a.t);
      const bn = Number.isNaN(b.t);
      if (an || bn) return an === bn ? a.index - b.index : an ? 1 : -1;
      return b.t - a.t || a.index - b.index;
    });
  }
  return keyed.map((k) => k.entry);
}

module.exports = { refreshAll, sortEntries, entryFromResult };
