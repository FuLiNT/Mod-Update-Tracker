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
  function finish(data) {
    const sorted = { ...data, entries: tracker.sortEntries(data.entries) };
    store.save(sorted);
    return sorted;
  }

  async function getState() {
    const data = store.load();
    return { ...data, entries: tracker.sortEntries(data.entries) };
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

  async function addEntry(result) {
    const data = store.load();
    const entry = tracker.entryFromResult(result);
    if (data.entries.some((e) => e.id === entry.id)) return finish(data);
    const [refreshed] = await tracker.refreshAll([entry], data.settings, fetchFn, now());
    return finish({ ...data, entries: [...data.entries, refreshed] });
  }

  async function removeEntry(id) {
    const data = store.load();
    return finish({ ...data, entries: data.entries.filter((e) => e.id !== id) });
  }

  async function refreshAll() {
    const data = store.load();
    const stamp = now();
    const entries = await tracker.refreshAll(data.entries, data.settings, fetchFn, stamp);
    return finish({ ...data, entries, lastCheckedAt: stamp.toISOString() });
  }

  async function saveSettings(settings) {
    const data = store.load();
    const input = settings && typeof settings === 'object' ? settings : {};
    const language = LANGUAGES.has(input.language) ? input.language : 'en';
    const curseforgeApiKey = typeof input.curseforgeApiKey === 'string' ? input.curseforgeApiKey.trim() : '';
    return finish({ ...data, settings: { language, curseforgeApiKey } });
  }

  return { getState, search, addEntry, removeEntry, refreshAll, saveSettings };
}

module.exports = { createHandlers };
