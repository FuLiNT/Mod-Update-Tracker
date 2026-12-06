'use strict';

const sources = require('./sources');
const tracker = require('./tracker');

const SOURCES = new Set(['modrinth', 'curseforge']);
const LANGUAGES = new Set(['en', 'tr']);

/**
 * Build the IPC handler set. Pure of Electron so it can be unit-tested.
 * @param {{store: {load(): any, save(data: any): void}, fetchFn: Function, now: () => Date}} deps
 */
function createHandlers({ store, fetchFn, now }) {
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

  // Copy refresh output (latest/error/checkedAt) onto entries that still exist.
  function mergeRefreshed(entries, refreshed) {
    const byId = new Map(refreshed.map((e) => [e.id, e]));
    return entries.map((e) => {
      const r = byId.get(e.id);
      return r ? { ...e, latest: r.latest, error: r.error, checkedAt: r.checkedAt } : e;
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

  async function search(query, kind, source) {
    if (!SOURCES.has(source)) return { error: 'UNKNOWN' };
    const safeKind = kind === 'modpack' ? 'modpack' : 'mod';
    const { settings } = store.load();
    try {
      const results = await sources.search(source, query, safeKind, settings, fetchFn);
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
      return finish({ ...data, settings: { language, curseforgeApiKey } });
    });
  }

  return { getState, search, addEntry, removeEntry, refreshAll, saveSettings };
}

module.exports = { createHandlers };
