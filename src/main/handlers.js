'use strict';

const sources = require('./sources');
const tracker = require('./tracker');
const { entriesToCsv } = require('./csv');

const SOURCES = new Set(['modrinth', 'curseforge']);
const LANGUAGES = new Set(['en', 'tr']);
const SORTS = new Set(['relevance', 'downloads', 'popular', 'updated']);
const THEMES = new Set(['dark', 'light']);
const STATUSES = new Set(['none', 'queued', 'filmed']);
const NOTE_LIMIT = 1000;
const EXTERNAL_HOSTS = new Set(['modrinth.com', 'www.modrinth.com', 'curseforge.com', 'www.curseforge.com']);

/**
 * Only https links to the two supported sites may be opened in the system browser.
 * @param {any} url
 * @returns {boolean}
 */
function isAllowedExternalUrl(url) {
  if (typeof url !== 'string') return false;
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && EXTERNAL_HOSTS.has(u.hostname) && !u.username && !u.password;
  } catch (err) {
    return false;
  }
}

function isNewer(next, prev) {
  if (!next || !prev) return false;
  return Date.parse(next.publishedAt) > Date.parse(prev.publishedAt);
}

/**
 * Build the IPC handler set. Pure of Electron so it can be unit-tested.
 * @param {{store: {load(): any, save(data: any): void}, fetchFn: Function, now: () => Date, openExternal?: (url: string) => any}} deps
 */
function createHandlers({ store, fetchFn, now, openExternal }) {
  // Promise-chain mutex: serializes every read-modify-write on the store.
  let tail = Promise.resolve();
  function withLock(fn) {
    const run = tail.then(fn);
    tail = run.catch(() => {});
    return run;
  }

  function sortedCopy(data) {
    return { ...data, entries: tracker.sortEntries(data.entries) };
  }

  function finish(data) {
    const sorted = sortedCopy(data);
    store.save(sorted);
    return sorted;
  }

  // Copy refresh output onto entries that still exist. A strictly newer release than the
  // one we had flags the entry as new until the user marks it seen.
  function mergeRefreshed(entries, refreshed) {
    const byId = new Map(refreshed.map((e) => [e.id, e]));
    return entries.map((e) => {
      const r = byId.get(e.id);
      if (!r) return e;
      return {
        ...e,
        latest: r.latest,
        history: r.history,
        stats: r.stats,
        url: r.url,
        isNew: e.isNew === true || isNewer(r.latest, e.latest),
        error: r.error,
        checkedAt: r.checkedAt,
      };
    });
  }

  function sanitizeResult(result) {
    if (result === null || typeof result !== 'object' || Array.isArray(result)) return null;
    if (!SOURCES.has(result.source)) return null;
    const projectId = typeof result.projectId === 'string' ? result.projectId.trim() : '';
    const name = typeof result.name === 'string' ? result.name.trim() : '';
    if (!projectId || !name) return null;
    return {
      source: result.source,
      projectId,
      name,
      kind: result.kind === 'modpack' ? 'modpack' : 'mod',
      summary: typeof result.summary === 'string' ? result.summary : '',
      iconUrl: typeof result.iconUrl === 'string' ? result.iconUrl : null,
    };
  }

  async function getState() {
    return sortedCopy(store.load());
  }

  async function search(query, kind, source, sort) {
    if (!SOURCES.has(source)) return { error: 'UNKNOWN' };
    const safeSort = SORTS.has(sort) ? sort : 'relevance';
    const safeKind = kind === 'modpack' ? 'modpack' : 'mod';
    const { settings } = store.load();
    try {
      const results = await sources.search(source, query, safeKind, settings, fetchFn, safeSort);
      return { results };
    } catch (err) {
      return { error: (err && err.code) || 'UNKNOWN' };
    }
  }

  // Runs under the lock: one request, so blocking others briefly is acceptable
  // and no concurrent change can be lost.
  function addEntry(result) {
    return withLock(async () => {
      const data = store.load();
      const clean = sanitizeResult(result);
      if (!clean) return sortedCopy(data);
      const entry = tracker.entryFromResult(clean);
      if (data.entries.some((e) => e.id === entry.id)) return sortedCopy(data);
      const [refreshed] = await tracker.refreshAll([entry], data.settings, fetchFn, now());
      return finish({ ...data, entries: [...data.entries, refreshed] });
    });
  }

  function removeEntry(id) {
    return withLock(async () => {
      const data = store.load();
      if (typeof id !== 'string') return sortedCopy(data);
      return finish({ ...data, entries: data.entries.filter((e) => e.id !== id) });
    });
  }

  async function refreshAll() {
    // Network I/O happens outside the lock; the result is merged into fresh data.
    const snapshot = await withLock(async () => store.load());
    const stamp = now();
    const refreshed = await tracker.refreshAll(snapshot.entries, snapshot.settings, fetchFn, stamp);
    return withLock(async () => {
      const data = store.load();
      return finish({
        ...data,
        entries: mergeRefreshed(data.entries, refreshed),
        lastCheckedAt: stamp.toISOString(),
      });
    });
  }

  function saveSettings(settings) {
    return withLock(async () => {
      const data = store.load();
      const input = settings && typeof settings === 'object' ? settings : {};
      const language = LANGUAGES.has(input.language) ? input.language : 'en';
      const curseforgeApiKey = typeof input.curseforgeApiKey === 'string' ? input.curseforgeApiKey.trim() : '';
      const theme = THEMES.has(input.theme) ? input.theme : data.settings.theme;
      const autoRefresh = typeof input.autoRefresh === 'boolean' ? input.autoRefresh : data.settings.autoRefresh;
      return finish({ ...data, settings: { language, curseforgeApiKey, theme, autoRefresh } });
    });
  }

  // Edits the user-owned fields only; everything else on the entry is left alone.
  function updateEntry(id, patch) {
    return withLock(async () => {
      const data = store.load();
      if (typeof id !== 'string' || patch === null || typeof patch !== 'object') return sortedCopy(data);
      const status = STATUSES.has(patch.status) ? patch.status : null;
      const note = typeof patch.note === 'string' ? patch.note.slice(0, NOTE_LIMIT) : null;
      const entries = data.entries.map((e) => {
        if (e.id !== id) return e;
        return { ...e, status: status === null ? e.status : status, note: note === null ? e.note : note };
      });
      return finish({ ...data, entries });
    });
  }

  // id 'all' clears the flag on every entry.
  function markSeen(id) {
    return withLock(async () => {
      const data = store.load();
      if (typeof id !== 'string') return sortedCopy(data);
      const entries = data.entries.map((e) => (id === 'all' || e.id === id ? { ...e, isNew: false } : e));
      return finish({ ...data, entries });
    });
  }

  async function openUrl(url) {
    if (!isAllowedExternalUrl(url) || typeof openExternal !== 'function') return false;
    await openExternal(url);
    return true;
  }

  async function buildCsv() {
    return entriesToCsv(store.load().entries);
  }

  return { getState, search, addEntry, removeEntry, refreshAll, saveSettings, updateEntry, markSeen, openUrl, buildCsv };
}

module.exports = { createHandlers, isAllowedExternalUrl };
