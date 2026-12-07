'use strict';

const sources = require('./sources');
const tracker = require('./tracker');
const { entriesToCsv } = require('./csv');
const { serializeList, parseList } = require('./share');
const modrinth = require('./sources/modrinth');

const SOURCES = new Set(['modrinth', 'curseforge']);
const LANGUAGES = new Set(['en', 'tr']);
const SORTS = new Set(['relevance', 'downloads', 'popular', 'updated']);
// Both APIs reject very deep paging; stay well inside their limits.
const MAX_OFFSET = 5000;
const CHECK_HOURS = new Set([1, 3, 6, 12, 24]);
const LIST_NAME_LIMIT = 40;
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
        compat: r.compat,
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

  async function search(query, kind, source, sort, offset) {
    if (!SOURCES.has(source)) return { error: 'UNKNOWN' };
    const safeSort = SORTS.has(sort) ? sort : 'relevance';
    const safeOffset = Number.isInteger(offset) && offset > 0 ? Math.min(offset, MAX_OFFSET) : 0;
    const safeKind = kind === 'modpack' ? 'modpack' : 'mod';
    const { settings } = store.load();
    try {
      const results = await sources.search(source, query, safeKind, settings, fetchFn, safeSort, safeOffset);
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
      const entry = { ...tracker.entryFromResult(clean), lists: [data.activeList] };
      const existing = data.entries.find((e) => e.id === entry.id);
      if (existing) {
        if (existing.lists.includes(data.activeList)) return sortedCopy(data);
        const entries = data.entries.map((e) => (e === existing ? { ...e, lists: [...e.lists, data.activeList] } : e));
        return finish({ ...data, entries });
      }
      const [refreshed] = await tracker.refreshAll([entry], data.settings, fetchFn, now());
      return finish({ ...data, entries: [...data.entries, refreshed] });
    });
  }

  function removeEntry(id) {
    return withLock(async () => {
      const data = store.load();
      if (typeof id !== 'string') return sortedCopy(data);
      // Leaves the other lists alone; an entry in no list is dropped.
      const entries = data.entries
        .map((e) => (e.id === id ? { ...e, lists: e.lists.filter((l) => l !== data.activeList) } : e))
        .filter((e) => e.lists.length > 0);
      return finish({ ...data, entries });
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
      const background = typeof input.background === 'boolean' ? input.background : data.settings.background;
      const checkHours = CHECK_HOURS.has(input.checkHours) ? input.checkHours : data.settings.checkHours;
      return finish({
        ...data,
        settings: { language, curseforgeApiKey, theme, autoRefresh, background, checkHours },
      });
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
        const next = status === null ? e.status : status;
        // Remember when it was filmed, to count the releases that came after.
        const filmedAt = next !== 'filmed' ? null : e.status === 'filmed' && e.filmedAt ? e.filmedAt : now().toISOString();
        return { ...e, status: next, note: note === null ? e.note : note, filmedAt };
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

  const inActiveList = (data) => tracker.sortEntries(data.entries.filter((e) => e.lists.includes(data.activeList)));

  async function buildCsv() {
    return entriesToCsv(inActiveList(store.load()));
  }

  function createList(name) {
    return withLock(async () => {
      const data = store.load();
      const clean = typeof name === 'string' ? name.trim().slice(0, LIST_NAME_LIMIT) : '';
      if (!clean) return sortedCopy(data);
      let n = 1;
      while (data.lists.some((l) => l.id === `list-${n}`)) n += 1;
      const list = { id: `list-${n}`, name: clean };
      return finish({ ...data, lists: [...data.lists, list], activeList: list.id });
    });
  }

  function deleteList(id) {
    return withLock(async () => {
      const data = store.load();
      if (id === 'main' || !data.lists.some((l) => l.id === id)) return sortedCopy(data);
      const entries = data.entries
        .map((e) => ({ ...e, lists: e.lists.filter((l) => l !== id) }))
        .filter((e) => e.lists.length > 0);
      const lists = data.lists.filter((l) => l.id !== id);
      return finish({ ...data, lists, entries, activeList: data.activeList === id ? 'main' : data.activeList });
    });
  }

  function setActiveList(id) {
    return withLock(async () => {
      const data = store.load();
      if (!data.lists.some((l) => l.id === id)) return sortedCopy(data);
      return finish({ ...data, activeList: id });
    });
  }

  // Add many projects to the active list at once. `patches` may carry fields to set on
  // each entry (note, status, installed, ...). New ones are fetched outside the lock.
  async function addMany(items) {
    const { addedIds } = await withLock(async () => {
      const data = store.load();
      const byId = new Map(data.entries.map((e) => [e.id, e]));
      const added = [];
      for (const { result, patch } of items) {
        const fresh = tracker.entryFromResult(result);
        const existing = byId.get(fresh.id);
        if (existing) {
          const lists = existing.lists.includes(data.activeList) ? existing.lists : [...existing.lists, data.activeList];
          const installed = patch && patch.installed ? patch.installed : existing.installed;
          byId.set(fresh.id, { ...existing, lists, installed });
        } else {
          byId.set(fresh.id, { ...fresh, ...patch, lists: [data.activeList] });
          added.push(fresh.id);
        }
      }
      finish({ ...data, entries: Array.from(byId.values()) });
      return { addedIds: new Set(added) };
    });
    const snapshot = store.load();
    const targets = snapshot.entries.filter((e) => addedIds.has(e.id));
    const refreshed = await tracker.refreshAll(targets, snapshot.settings, fetchFn, now());
    return withLock(async () => {
      const data = store.load();
      return finish({ ...data, entries: mergeRefreshed(data.entries, refreshed) });
    });
  }

  async function exportList() {
    const data = store.load();
    const list = data.lists.find((l) => l.id === data.activeList);
    return serializeList(list ? list.name : '', inActiveList(data));
  }

  async function importList(text) {
    const parsed = parseList(text);
    if (!parsed) return { error: 'BAD_FILE' };
    const items = parsed.items.map(({ source, projectId, name, kind, status, note, filmedAt }) => ({
      result: { source, projectId, name, kind, iconUrl: null },
      patch: { status, note, filmedAt },
    }));
    return { data: await addMany(items), count: items.length };
  }

  /**
   * Add the mods found in a folder. Only files Modrinth recognises can be identified.
   * @param {{file: string, sha1: string}[]} files
   */
  async function importMods(files) {
    try {
      const found = await modrinth.lookupHashes(files.map((f) => f.sha1), fetchFn);
      const versions = Array.from(found.values());
      const projects = await modrinth.getProjects(Array.from(new Set(versions.map((v) => v.projectId))), fetchFn);
      const byId = new Map(projects.map((p) => [p.projectId, p]));
      const items = [];
      for (const v of versions) {
        const p = byId.get(v.projectId);
        if (!p) continue;
        items.push({
          result: { source: 'modrinth', ...p },
          patch: {
            installed: {
              versionName: v.versionName, publishedAt: v.publishedAt, gameVersions: v.gameVersions, loaders: v.loaders,
            },
          },
        });
      }
      const unknown = files.filter((f) => !found.has(f.sha1)).map((f) => f.file);
      return { data: await addMany(items), total: files.length, found: files.length - unknown.length, unknown };
    } catch (err) {
      return { error: (err && err.code) || 'UNKNOWN' };
    }
  }

  function findEntry(data, id) {
    return data.entries.find((e) => e.id === id) || null;
  }

  async function guarded(fn) {
    try {
      return await fn();
    } catch (err) {
      return { error: (err && err.code) || 'UNKNOWN' };
    }
  }

  function getChangelog(entryId, releaseId) {
    return guarded(async () => {
      const data = store.load();
      const entry = findEntry(data, entryId);
      const releases = entry ? [entry.latest, ...entry.history] : [];
      if (!releases.some((r) => r && r.id === releaseId)) return { error: 'NOT_FOUND' };
      return { text: await sources.getChangelog(entry.source, entry.projectId, releaseId, data.settings, fetchFn) };
    });
  }

  // Required dependencies of the newest release, marked with whether the active list has them.
  function getDependencies(entryId) {
    return guarded(async () => {
      const data = store.load();
      const entry = findEntry(data, entryId);
      const ids = (entry && entry.latest && entry.latest.requires) || [];
      const projects = entry ? await sources.getProjects(entry.source, ids, data.settings, fetchFn) : [];
      const have = new Set(inActiveList(data).filter((e) => e.source === (entry && entry.source)).map((e) => e.projectId));
      return { items: projects.map((p) => ({ ...p, source: entry.source, tracked: have.has(p.projectId) })) };
    });
  }

  // Modpack contents; only Modrinth publishes them through its API.
  function getContents(entryId) {
    return guarded(async () => {
      const data = store.load();
      const entry = findEntry(data, entryId);
      if (!entry || entry.source !== 'modrinth' || entry.kind !== 'modpack') return { error: 'NOT_FOUND' };
      const { projectIds, files } = await modrinth.getContents(entry.projectId, fetchFn);
      const projects = await modrinth.getProjects(projectIds, fetchFn);
      return { names: projects.map((p) => p.name).sort((a, b) => a.localeCompare(b)), files };
    });
  }

  return {
    getState, search, addEntry, removeEntry, refreshAll, saveSettings, updateEntry, markSeen, openUrl, buildCsv,
    createList, deleteList, setActiveList, exportList, importList, importMods,
    getChangelog, getDependencies, getContents,
  };
}

module.exports = { createHandlers, isAllowedExternalUrl };
