'use strict';

const sources = require('./sources');
const tracker = require('./tracker');
const { entriesToCsv } = require('./csv');
const { serializeList, parseList } = require('./share');
const modrinth = require('./sources/modrinth');
const curseforge = require('./sources/curseforge');
const steam = require('./sources/steam');
const { MAX_ADDED, makeGame, cleanGames, allGames, sourcesOf, gameById, gameOfList } = require('../shared/games');
const catalogue = require('./catalogue');
const extra = require('./sources/extra');
const updater = require('./updater');
const prismTools = require('./prism');
const creators = require('./creators');
const { availableUpdate } = require('../shared/insights');

const SOURCES = new Set(['modrinth', 'curseforge', 'steam', ...Object.keys(extra)]);
const LANGUAGES = new Set(['en', 'tr']);
const SORTS = new Set(['relevance', 'downloads', 'popular', 'updated']);
// Both APIs reject very deep paging; stay well inside their limits.
const MAX_OFFSET = 5000;
const CHECK_HOURS = new Set([1, 3, 6, 12, 24]);
const LIST_NAME_LIMIT = 40;
const PAGE_SIZES = new Set([20, 50]);
const MAX_ADD = 50;
const SEARCH_MODES = new Set(['scroll', 'pages']);
const TABLE_SORTS = new Set(['lastUpdate', 'name', 'downloads']);
const THEMES = new Set(['system', 'dark', 'light', 'amoled', 'midnight', 'sepia']);
const LAYOUTS = new Set(['table', 'sidebar', 'cards']);
// Appearance: switches, and settings with a fixed set of values.
const LOOK_FLAGS = ['effects', 'ambient', 'glass', 'ageDots', 'charts', 'stagger', 'countUp', 'topButton', 'toasts', 'progress'];
const LOOK_CHOICES = {
  layout: LAYOUTS,
  density: new Set(['comfortable', 'compact']),
  textSize: new Set(['small', 'normal', 'large']),
  corners: new Set(['sharp', 'normal', 'round']),
  accent: new Set(['game', 'green', 'blue', 'purple', 'orange', 'pink', 'red']),
};
const BACKUP_FORMAT = 'mod-update-tracker/backup';
const MAX_BACKUP_ENTRIES = 5000;
const NOTE_LIMIT = 1000;
const CREATOR_ID = {
  modrinth: /^\w{1,64}$/, curseforge: /^\d{1,12}$/, steam: /^\d{17}$/, thunderstore: /^\w{1,128}$/,
  hangar: /^\w[\w.-]{0,63}$/, spiget: /^\d{1,10}$/, github: /^[\w-]{1,39}$/, factorio: /^[\w.-]{1,64}$/,
  vintagestory: /^\d{1,10}$/, nexus: /^\d{1,12}$/, modio: /^\d{1,12}$/,
};
const EXTERNAL_HOSTS = new Set([
  'thunderstore.io', 'hangar.papermc.io', 'www.spigotmc.org', 'github.com', 'mods.factorio.com',
  'mods.vintagestory.at', 'www.nexusmods.com', 'mod.io',
  'modrinth.com', 'www.modrinth.com', 'curseforge.com', 'www.curseforge.com', 'steamcommunity.com']);

/**
 * Only https links to the supported sites may be opened in the system browser.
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
 * @param {{store: {load(): any, save(data: any): void}, fetchFn: Function, downloadFetch?: Function, now: () => Date, openExternal?: (url: string) => any}} deps
 */
function createHandlers({
  store, fetchFn, downloadFetch = fetchFn, now, openExternal, prism = prismTools,
}) {
  // Promise-chain mutex: serializes every read-modify-write on the store.
  let tail = Promise.resolve();
  function withLock(fn) {
    const run = tail.then(fn);
    tail = run.catch(() => {});
    return run;
  }

  // What the renderer sees: `installed` is the active list's install of each entry.
  const installOf = (entry, listId) => (entry.installs && entry.installs[listId]) || null;

  function sortedCopy(data) {
    const entries = tracker.sortEntries(data.entries).map(({ installs, ...e }) => ({ ...e, installed: installOf({ installs }, data.activeList) }));
    return { ...data, entries };
  }

  // An entry that leaves a list loses that list's install with it.
  function leaveList(entry, listId) {
    const { [listId]: gone, ...installs } = entry.installs || {};
    return { ...entry, installs, lists: entry.lists.filter((l) => l !== listId) };
  }

  function finish(data) {
    store.save({ ...data, entries: tracker.sortEntries(data.entries) });
    return sortedCopy(data);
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

  // A Steam tab takes a pasted Workshop link as readily as a name.
  async function searchSteam(query, kind, game, settings, sort, offset, limit) {
    const id = steam.parseWorkshopId(query);
    if (id) return offset ? [] : [await steam.lookup(id, game.steamAppId, fetchFn)];
    return steam.search(query, kind, game.steamAppId, settings.steamApiKey, fetchFn, sort, offset, limit);
  }

  async function search(query, kind, source, sort, offset, limit) {
    if (!SOURCES.has(source)) return { error: 'UNKNOWN' };
    const safeSort = SORTS.has(sort) ? sort : 'relevance';
    const safeOffset = Number.isInteger(offset) && offset > 0 ? Math.min(offset, MAX_OFFSET) : 0;
    const safeKind = kind === 'modpack' ? 'modpack' : 'mod';
    const data = store.load();
    const { settings } = data;
    const game = gameOfList(data, data.activeList);
    if (!sourcesOf(game).includes(source)) return { error: 'UNKNOWN' };
    try {
      const safeLimit = PAGE_SIZES.has(limit) ? limit : 20;
      const results = extra[source]
        ? await extra[source].search(query, safeKind, game, settings, fetchFn, safeSort, safeOffset, safeLimit)
        : source === 'steam'
        ? await searchSteam(query, safeKind, game, settings, safeSort, safeOffset, safeLimit)
        : await sources.search(source, query, safeKind, settings, fetchFn, safeSort, safeOffset, safeLimit, game.curseforgeId);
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
      if (!clean || !sourcesOf(gameOfList(data, data.activeList)).includes(clean.source)) return sortedCopy(data);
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

  function removeMany(ids) {
    return withLock(async () => {
      const data = store.load();
      const gone = new Set((Array.isArray(ids) ? ids : []).filter((id) => typeof id === 'string'));
      if (gone.size === 0) return sortedCopy(data);
      // Leaves the other lists alone; an entry in no list is dropped.
      const entries = data.entries
        .map((e) => (gone.has(e.id) ? leaveList(e, data.activeList) : e))
        .filter((e) => e.lists.length > 0);
      return finish({ ...data, entries });
    });
  }

  const removeEntry = (id) => removeMany([id]);

  async function refreshAll() {
    // Network I/O happens outside the lock; the result is merged into fresh data.
    const snapshot = await withLock(async () => store.load());
    const stamp = now();
    const refreshed = await tracker.refreshAll(snapshot.entries, snapshot.settings, fetchFn, stamp);
    const looked = new Map((await creators.refresh(snapshot.creators, snapshot.settings, fetchFn, stamp, snapshot.games)).map((c) => [c.id, c]));
    return withLock(async () => {
      const data = store.load();
      return finish({
        ...data,
        entries: mergeRefreshed(data.entries, refreshed),
        // One unfollowed meanwhile stays gone.
        creators: data.creators.map((c) => looked.get(c.id) || c),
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
      const steamApiKey = typeof input.steamApiKey === 'string' ? input.steamApiKey.trim() : '';
      const modioApiKey = typeof input.modioApiKey === 'string' ? input.modioApiKey.trim() : '';
      const modioApiPath = typeof input.modioApiPath === 'string' ? input.modioApiPath.trim() : '';
      const theme = THEMES.has(input.theme) ? input.theme : data.settings.theme;
      const autoRefresh = typeof input.autoRefresh === 'boolean' ? input.autoRefresh : data.settings.autoRefresh;
      const background = typeof input.background === 'boolean' ? input.background : data.settings.background;
      const checkHours = CHECK_HOURS.has(input.checkHours) ? input.checkHours : data.settings.checkHours;
      const startWithWindows = typeof input.startWithWindows === 'boolean' ? input.startWithWindows : data.settings.startWithWindows;
      const searchMode = SEARCH_MODES.has(input.searchMode) ? input.searchMode : data.settings.searchMode;
      const tableSort = TABLE_SORTS.has(input.tableSort) ? input.tableSort : data.settings.tableSort;
      const looks = {};
      for (const flag of LOOK_FLAGS) looks[flag] = typeof input[flag] === 'boolean' ? input[flag] : data.settings[flag];
      for (const [name, allowed] of Object.entries(LOOK_CHOICES)) looks[name] = allowed.has(input[name]) ? input[name] : data.settings[name];
      return finish({
        ...data,
        settings: {
          searchMode, tableSort, ...looks, language, curseforgeApiKey, steamApiKey, modioApiKey, modioApiPath, theme, autoRefresh, background, checkHours, startWithWindows, prismPath: data.settings.prismPath,
        },
      });
    });
  }

  // Edits the user-owned fields only; everything else on the entry is left alone.
  function updateEntry(id, patch) {
    return withLock(async () => {
      const data = store.load();
      if (typeof id !== 'string' || patch === null || typeof patch !== 'object') return sortedCopy(data);
      const change = {};
      if (typeof patch.note === 'string') change.note = patch.note.slice(0, NOTE_LIMIT);
      if (typeof patch.pinned === 'boolean') change.pinned = patch.pinned;
      if (Object.keys(change).length === 0) return sortedCopy(data);
      const entries = data.entries.map((e) => (e.id === id ? { ...e, ...change } : e));
      return finish({ ...data, entries });
    });
  }

  // id 'all' clears the flag on every entry.
  function markSeen(id) {
    return withLock(async () => {
      const data = store.load();
      if (typeof id !== 'string') return sortedCopy(data);
      const entries = data.entries.map((e) => (id === 'all' || e.id === id ? { ...e, isNew: false } : e));
      const followed = id === 'all'
        ? data.creators.map((c) => ({ ...c, projects: c.projects.map((p) => ({ ...p, flag: null })) }))
        : data.creators;
      return finish({ ...data, entries, creators: followed });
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
      const list = { id: `list-${n}`, name: clean, game: gameOfList(data, data.activeList).id };
      return finish(activate({ ...data, lists: [...data.lists, list] }, list.id));
    });
  }

  function deleteList(id) {
    return withLock(async () => {
      const data = store.load();
      if (allGames(data.games).some((g) => g.home === id) || !data.lists.some((l) => l.id === id)) return sortedCopy(data);
      const entries = data.entries
        .map((e) => leaveList(e, id))
        .filter((e) => e.lists.length > 0);
      const lists = data.lists.filter((l) => l.id !== id);
      const next = { ...data, lists, entries };
      return finish(data.activeList === id ? activate(next, gameOfList(data, id).home) : next);
    });
  }

  function setActiveList(id) {
    return withLock(async () => {
      const data = store.load();
      if (!data.lists.some((l) => l.id === id)) return sortedCopy(data);
      return finish(activate(data, id));
    });
  }

  // Remember the list per game, so a game tab reopens where it was left.
  function activate(data, listId) {
    const game = gameOfList(data, listId).id;
    return { ...data, activeList: listId, lastList: { ...data.lastList, [game]: listId } };
  }

  function setGame(id) {
    return withLock(async () => {
      const data = store.load();
      const game = gameById(id, data.games);
      if (game.id !== id || gameOfList(data, data.activeList).id === id) return sortedCopy(data);
      const last = data.lastList[id];
      const listId = data.lists.some((l) => l.id === last && l.game === id) ? last : game.home;
      return finish(activate(data, listId));
    });
  }

  async function findGames(query) {
    try {
      return { games: await catalogue.findGames(query, store.load().settings, fetchFn) };
    } catch (err) {
      return { error: (err && err.code) || 'UNKNOWN' };
    }
  }

  // Adds a game and opens its tab; a game already there is just opened.
  function addGame(input) {
    return withLock(async () => {
      const data = store.load();
      const { source, ref, name } = input && typeof input === 'object' ? input : {};
      const game = makeGame(source, ref, name);
      if (!game) return { error: 'UNKNOWN' };
      if (data.games.some((g) => g.id === game.id)) return { data: finish(activate(data, game.home)) };
      if (data.games.length >= MAX_ADDED) return { error: 'TOO_MANY_GAMES' };
      const next = { ...data, games: [...data.games, game], lists: [...data.lists, { id: game.home, name: '', game: game.id }] };
      return { data: finish(activate(next, game.home)) };
    });
  }

  // Takes the game's lists, the entries that were only in them and its creators along.
  // The order of the game tabs, as the user dragged them.
  function setGameOrder(ids) {
    return withLock(async () => {
      const data = store.load();
      const known = new Set(allGames(data.games).map((g) => g.id));
      const gameOrder = [...new Set(Array.isArray(ids) ? ids : [])].filter((id) => known.has(id));
      return finish({ ...data, gameOrder });
    });
  }

  function removeGame(id) {
    return withLock(async () => {
      const data = store.load();
      if (!data.games.some((g) => g.id === id)) return sortedCopy(data);
      const gone = data.lists.filter((l) => l.game === id).map((l) => l.id);
      const entries = data.entries
        .map((e) => gone.reduce(leaveList, e))
        .filter((e) => e.lists.length > 0);
      const lastList = { ...data.lastList };
      delete lastList[id];
      const next = {
        ...data,
        games: data.games.filter((g) => g.id !== id),
        lists: data.lists.filter((l) => l.game !== id),
        entries,
        creators: data.creators.filter((c) => c.game !== id),
        lastList,
      };
      return finish(gone.includes(data.activeList) ? activate(next, 'main') : next);
    });
  }

  // Add many projects to the active list at once. `patches` may carry fields to set on
  // each entry (note, installed). New ones are fetched outside the lock. `listId` is
  // fixed by the caller before any network wait, so switching tabs cannot move them.
  async function addItems(items, listId) {
    const { addedIds } = await withLock(async () => {
      const data = store.load();
      const allowed = data.lists.some((l) => l.id === listId) ? sourcesOf(gameOfList(data, listId)) : [];
      const byId = new Map(data.entries.map((e) => [e.id, e]));
      const added = [];
      for (const { result, patch } of items.filter((i) => allowed.includes(i.result.source))) {
        const fresh = tracker.entryFromResult(result);
        const existing = byId.get(fresh.id);
        const { installed, ...fields } = patch || {};
        const installs = { ...(existing && existing.installs), ...(installed ? { [listId]: installed } : {}) };
        if (existing) {
          const lists = existing.lists.includes(listId) ? existing.lists : [...existing.lists, listId];
          byId.set(fresh.id, { ...existing, lists, installs });
        } else {
          byId.set(fresh.id, { ...fresh, ...fields, installs, lists: [listId] });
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

  // "Follow all" on one page of search results.
  async function addMany(results) {
    const clean = (Array.isArray(results) ? results : []).slice(0, MAX_ADD).map(sanitizeResult).filter(Boolean);
    return addItems(clean.map((result) => ({ result })), store.load().activeList);
  }

  // Everything but the settings and keys, so a backup can be shared or moved safely.
  async function exportBackup() {
    const { games, lists, entries, creators, lastList } = store.load();
    // Only what the user chose to track: no install folders, no fetched release data.
    return JSON.stringify({
      format: BACKUP_FORMAT,
      version: 1,
      games,
      lists: lists.map(({ id, name, game }) => ({ id, name, game })),
      entries: entries.map((e) => ({ source: e.source, projectId: e.projectId, name: e.name, kind: e.kind, note: e.note || '', pinned: e.pinned === true, lists: e.lists })),
      creators: creators.map(({ game, source, creatorId, name, iconUrl }) => ({ game, source, creatorId, name, iconUrl })),
      lastList,
    }, null, 2);
  }

  // Merges into what is there: nothing is lost, and a list whose id is taken by a
  // different list gets a new id, with the entries that point at it.
  function importBackup(text) {
    return withLock(async () => {
      let doc;
      try {
        doc = JSON.parse(String(text).replace(/^\uFEFF/, ''));
      } catch (err) {
        return { error: 'BAD_FILE' };
      }
      if (!doc || doc.format !== BACKUP_FORMAT) return { error: 'BAD_FILE' };
      const text1 = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
      const rawLists = Array.isArray(doc.lists) ? doc.lists.slice(0, 200) : [];
      const rawEntries = Array.isArray(doc.entries) ? doc.entries : [];
      if (rawEntries.length > MAX_BACKUP_ENTRIES) return { error: 'BAD_FILE' };
      // A backup is untrusted: everything is rebuilt from a whitelist, and release data
      // comes from the sources again, never from the file.
      const data = store.load();
      const games = [...data.games];
      for (const game of cleanGames(doc.games)) {
        if (games.length < MAX_ADDED && !games.some((g) => g.id === game.id)) games.push(game);
      }
      const gameIds = new Set(allGames(games).map((g) => g.id));
      const incoming = {
        lists: rawLists
          .filter((l) => l && typeof l === 'object' && typeof l.id === 'string' && /^[\w-]{1,40}$/.test(l.id) && gameIds.has(l.game))
          .map((l) => ({ id: l.id, name: text1(l.name, 100), game: l.game })),
        entries: [],
        creators: [],
      };
      for (const raw of rawEntries) {
        const clean = sanitizeResult(raw);
        if (!clean || !Array.isArray(raw.lists)) continue;
        const entry = tracker.entryFromResult({ ...clean, name: clean.name.slice(0, 200), summary: '', iconUrl: null });
        incoming.entries.push({ ...entry, note: text1(raw.note, 1000), pinned: raw.pinned === true, lists: raw.lists.filter((l) => typeof l === 'string').slice(0, 50) });
      }
      for (const raw of Array.isArray(doc.creators) ? doc.creators.slice(0, 500) : []) {
        if (!raw || typeof raw !== 'object' || !gameIds.has(raw.game) || !CREATOR_ID[raw.source]) continue;
        const name = text1(raw.name, 100);
        if (!name || !CREATOR_ID[raw.source].test(String(raw.creatorId))) continue;
        incoming.creators.push({
          id: `${raw.game}:${raw.source}:${raw.creatorId}`, game: raw.game, source: raw.source, creatorId: String(raw.creatorId), name,
          iconUrl: typeof raw.iconUrl === 'string' && raw.iconUrl.startsWith('https://') ? raw.iconUrl : null,
          projects: [], checkedAt: null, error: null,
        });
      }
      const lists = [...data.lists];
      for (const game of games) if (!lists.some((l) => l.id === game.home)) lists.push({ id: game.home, name: '', game: game.id });
      const idMap = new Map();
      for (const list of incoming.lists) {
        // The same list again, even under another id, is not added twice.
        const twin = lists.find((l) => l.name === list.name && l.game === list.game && (l.id === list.id || l.name !== ''));
        const taken = lists.some((l) => l.id === list.id);
        if (twin) {
          idMap.set(list.id, twin.id);
        } else if (taken) {
          let n = 1;
          while (lists.some((l) => l.id === `list-${n}`)) n += 1;
          lists.push({ ...list, id: `list-${n}` });
          idMap.set(list.id, `list-${n}`);
        } else {
          lists.push(list);
          idMap.set(list.id, list.id);
        }
      }
      const entries = new Map(data.entries.map((e) => [e.id, e]));
      for (const entry of incoming.entries) {
        const mapped = entry.lists.map((l) => idMap.get(l)).filter(Boolean);
        if (!mapped.length) continue;
        // Install records hold folders and file names of one computer; a backup file is
        // untrusted input, so they are never taken from it.
        const have = entries.get(entry.id);
        if (have) {
          entries.set(entry.id, { ...have, lists: Array.from(new Set([...have.lists, ...mapped])) });
        } else {
          entries.set(entry.id, { ...entry, lists: Array.from(new Set(mapped)), installs: {} });
        }
      }
      const known = new Set(data.creators.map((c) => c.id));
      const creatorsNew = incoming.creators.filter((c) => !known.has(c.id));
      const saved = finish({ ...data, games, lists, entries: Array.from(entries.values()), creators: [...data.creators, ...creatorsNew] });
      return { data: saved, count: incoming.entries.length };
    });
  }

  async function exportList() {
    const data = store.load();
    const list = data.lists.find((l) => l.id === data.activeList);
    return serializeList(list ? list.name : '', inActiveList(data), gameOfList(data, data.activeList).id);
  }

  async function importList(text) {
    const data = store.load();
    const parsed = parseList(text, data.games);
    if (!parsed) return { error: 'BAD_FILE' };
    if (parsed.game !== gameOfList(data, data.activeList).id) return { error: 'WRONG_GAME' };
    const items = parsed.items.map(({ source, projectId, name, kind, note }) => ({
      result: { source, projectId, name, kind, iconUrl: null },
      patch: { note },
    }));
    return { data: await addItems(items, data.activeList), count: items.length };
  }

  /**
   * Add the mods found in a folder. Files are looked up on Modrinth first; the rest on
   * CurseForge when an API key is set.
   * @param {{file: string, sha1: string, fingerprint: number}[]} files
   * @param {string} dir the folder, remembered so updates can be installed into it
   */
  async function importMods(files, dir) {
    const listId = store.load().activeList;
    try {
      const items = [];
      const recognised = new Set();
      const collect = (source, matches, projects) => {
        const byId = new Map(projects.map((p) => [p.projectId, p]));
        for (const { file, match } of matches) {
          const project = byId.get(match.projectId);
          if (!project) continue;
          recognised.add(file);
          const { versionName, publishedAt, gameVersions, loaders, channel } = match;
          items.push({
            result: { source, ...project },
            patch: { installed: { versionName, publishedAt, gameVersions, loaders, channel, file, dir } },
          });
        }
      };
      const idsOf = (matches) => Array.from(new Set(matches.map((m) => m.match.projectId)));

      const bySha = await modrinth.lookupHashes(files.map((f) => f.sha1), fetchFn);
      const onModrinth = files.filter((f) => bySha.has(f.sha1)).map((f) => ({ file: f.file, match: bySha.get(f.sha1) }));
      collect('modrinth', onModrinth, await modrinth.getProjects(idsOf(onModrinth), fetchFn));

      // CurseForge is a bonus: without a key, or if it fails, the Modrinth results stand.
      const rest = files.filter((f) => !bySha.has(f.sha1));
      const { curseforgeApiKey } = store.load().settings;
      let curseforgeError = null;
      if (rest.length && curseforgeApiKey) {
        try {
          const byPrint = await curseforge.matchFingerprints(rest.map((f) => f.fingerprint), curseforgeApiKey, fetchFn);
          const matches = rest.filter((f) => byPrint.has(f.fingerprint)).map((f) => ({ file: f.file, match: byPrint.get(f.fingerprint) }));
          if (matches.length) collect('curseforge', matches, await curseforge.getProjects(idsOf(matches), curseforgeApiKey, fetchFn));
        } catch (err) {
          curseforgeError = (err && err.code) || 'UNKNOWN';
        }
      }

      const unknown = files.filter((f) => !recognised.has(f.file)).map((f) => f.file);
      return { data: await addItems(items, listId), total: files.length, found: files.length - unknown.length, unknown, curseforgeError };
    } catch (err) {
      return { error: (err && err.code) || 'UNKNOWN' };
    }
  }

  // Add the Workshop mods Steam has downloaded for the game of the active list.
  function importWorkshop(ids) {
    const data = store.load();
    const game = gameOfList(data, data.activeList);
    return guarded(async () => {
      if (!game.sources.includes('steam')) return { error: 'UNKNOWN' };
      const details = await steam.getDetails(ids, fetchFn);
      const items = Array.from(details.values())
        .filter((d) => [Number(d.consumer_app_id), Number(d.creator_app_id)].includes(game.steamAppId))
        .map((d) => ({
          result: { source: 'steam', projectId: String(d.publishedfileid), name: d.title, kind: 'mod', iconUrl: d.preview_url || null },
        }));
      return { data: await addItems(items, data.activeList), total: ids.length, found: items.length };
    });
  }

  const gameHas = (data, source) => sourcesOf(gameOfList(data, data.activeList)).includes(source);

  // Mark the ones already followed in the current game.
  function withFollowed(found, data) {
    const game = gameOfList(data, data.activeList).id;
    const have = new Set(data.creators.map((c) => c.id));
    return { items: found.map((c) => ({ ...c, followed: have.has(`${game}:${c.source}:${c.creatorId}`) })) };
  }

  function findCreators(source, projectId) {
    const data = store.load();
    return guarded(async () => {
      if (!gameHas(data, source) || typeof projectId !== 'string') return { error: 'UNKNOWN' };
      return withFollowed(await creators.ofProject(source, projectId, data.settings, fetchFn), data);
    });
  }

  function searchCreators(query, source) {
    const data = store.load();
    return guarded(async () => {
      if (!gameHas(data, source)) return { error: 'UNKNOWN' };
      return withFollowed(await creators.search(source, query, data.settings, fetchFn, gameOfList(data, data.activeList)), data);
    });
  }

  // Their projects are fetched at once, so the view is filled without a refresh.
  function followCreator(creator) {
    const data = store.load();
    return guarded(async () => {
      const input = creator && typeof creator === 'object' ? creator : {};
      const { source, creatorId } = input;
      const name = typeof input.name === 'string' ? input.name.trim().slice(0, 100) : '';
      if (!gameHas(data, source) || !name || !CREATOR_ID[source].test(String(creatorId))) return { error: 'UNKNOWN' };
      const game = gameOfList(data, data.activeList).id;
      const id = `${game}:${source}:${creatorId}`;
      if (data.creators.some((c) => c.id === id)) return { data: sortedCopy(data) };
      const iconUrl = typeof input.iconUrl === 'string' && input.iconUrl.startsWith('https://') ? input.iconUrl : null;
      const fresh = { id, game, source, creatorId: String(creatorId), name, iconUrl, projects: [], checkedAt: null, error: null };
      const [looked] = await creators.refresh([fresh], data.settings, fetchFn, now(), data.games);
      if (looked.error) return { error: looked.error };
      const saved = await withLock(async () => {
        const latest = store.load();
        return finish({ ...latest, creators: [...latest.creators.filter((c) => c.id !== id), looked] });
      });
      return { data: saved };
    });
  }

  function unfollowCreator(id) {
    return withLock(async () => {
      const data = store.load();
      return finish({ ...data, creators: data.creators.filter((c) => c.id !== id) });
    });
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

  // Download the newer build of an imported mod into its folder. Everything comes from
  // stored data; the renderer only names the entry.
  // `listId` is fixed when the work starts: switching lists must not move the target folder.
  async function installOne(entryId, listId) {
    const data = store.load();
    const entry = findEntry(data, entryId);
    const installed = entry && installOf(entry, listId);
    const release = installed && availableUpdate({ ...entry, installed });
    if (!release || !release.id) return { error: 'NOT_FOUND' };
    if (!installed.dir || !installed.file) return { error: 'FILE_MISSING' };
    const download = await getDownload(entry, release, data.settings);
    const { file, backup } = await updater.installUpdate({
      dir: installed.dir, oldFile: installed.file, download, fetchFn: downloadFetch,
    });
    const { versionName, publishedAt, gameVersions, loaders, channel } = release;
    const { dir } = installed;
    const previous = {
      versionName: installed.versionName, publishedAt: installed.publishedAt, gameVersions: installed.gameVersions,
      loaders: installed.loaders, channel: installed.channel, file: installed.file,
    };
    const next = { versionName, publishedAt, gameVersions, loaders, channel, file, dir, backup, previous };
    const saved = await saveInstall(entryId, listId, next);
    return { data: saved, file, backup };
  }

  function saveInstall(entryId, listId, installed) {
    return withLock(async () => {
      const data = store.load();
      const entries = data.entries.map((e) => (e.id === entryId ? { ...e, installs: { ...e.installs, [listId]: installed } } : e));
      return finish({ ...data, entries });
    });
  }

  // Updates, restores and Prism launches share one queue: they touch files and run one at a time.
  let queue = Promise.resolve();
  function queued(fn) {
    const run = queue.then(() => guarded(fn));
    queue = run;
    return run;
  }

  const installUpdate = (entryId) => {
    const listId = store.load().activeList;
    return queued(() => installOne(entryId, listId));
  };

  // Every installed mod with a newer build, one after another. A failure does not stop the rest.
  function installAll() {
    const listId = store.load().activeList;
    return queued(async () => {
      const done = [];
      const failed = [];
      const data = store.load();
      for (const entry of tracker.sortEntries(data.entries)) {
        const installed = entry.lists.includes(listId) && installOf(entry, listId);
        if (!installed || !availableUpdate({ ...entry, installed })) continue;
        try {
          const res = await installOne(entry.id, listId);
          if (res.error) failed.push({ name: entry.name, error: res.error });
          else done.push(entry.name);
        } catch (err) {
          failed.push({ name: entry.name, error: (err && err.code) || 'UNKNOWN' });
        }
      }
      return { data: sortedCopy(store.load()), done, failed };
    });
  }

  // Undo the last install of an entry: the old file comes back, the new one is kept as .old.
  function restoreUpdate(entryId) {
    const listId = store.load().activeList;
    return queued(async () => {
      const entry = findEntry(store.load(), entryId);
      const installed = entry && installOf(entry, listId);
      if (!installed || !installed.backup || !installed.previous) return { error: 'NOT_FOUND' };
      const { file } = await updater.restoreUpdate({ dir: installed.dir, file: installed.file, backup: installed.backup });
      const next = { ...installed.previous, file, dir: installed.dir };
      return { data: await saveInstall(entryId, listId, next), file };
    });
  }

  function getDownload(entry, release, settings) {
    return entry.source === 'modrinth'
      ? modrinth.getDownload(release.id, fetchFn)
      : curseforge.getDownload(entry.projectId, release.id, settings.curseforgeApiKey, fetchFn);
  }

  // Let Prism Launcher create an instance from a modpack. Prism downloads and imports the
  // file itself; the app only passes it a link from the two sites' download servers.
  function prismImport(entryId) {
    return queued(async () => {
      const data = store.load();
      const entry = findEntry(data, entryId);
      const release = entry && entry.kind === 'modpack' && entry.latest;
      if (!release || !release.id) return { error: 'NOT_FOUND' };
      const exe = prism.find(data.settings.prismPath);
      if (!exe) return { error: 'NO_PRISM' };
      const { url } = await getDownload(entry, release, data.settings);
      if (!updater.isAllowedDownload(url)) return { error: 'NO_DOWNLOAD' };
      prism.launch(exe, url);
      return { name: entry.name, version: release.versionName };
    });
  }

  // The path comes from a file dialog in the main process; only a real Prism executable is kept.
  function setPrismPath(file) {
    return withLock(async () => {
      const data = store.load();
      if (!prism.accept(file)) return { error: 'NO_PRISM' };
      return { data: finish({ ...data, settings: { ...data.settings, prismPath: file } }) };
    });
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

  // Modpack contents (Modrinth publishes them) or the mods of a Steam collection.
  function getContents(entryId) {
    return guarded(async () => {
      const data = store.load();
      const entry = findEntry(data, entryId);
      if (!entry || entry.kind !== 'modpack') return { error: 'NOT_FOUND' };
      if (entry.source === 'steam') {
        const have = new Set(inActiveList(data).filter((e) => e.source === 'steam').map((e) => e.projectId));
        const mods = await steam.getContents(entry.projectId, fetchFn);
        return { items: mods.map((m) => ({ ...m, tracked: have.has(m.projectId) })) };
      }
      if (entry.source !== 'modrinth') return { error: 'NOT_FOUND' };
      const { projectIds, files } = await modrinth.getContents(entry.projectId, fetchFn);
      const projects = await modrinth.getProjects(projectIds, fetchFn);
      return { names: projects.map((p) => p.name).sort((a, b) => a.localeCompare(b)), files };
    });
  }

  return {
    getState, setGame, findGames, addGame, removeGame, setGameOrder, importWorkshop, exportBackup, importBackup, findCreators, searchCreators, followCreator, unfollowCreator, search, addEntry, addMany, removeEntry, removeMany, refreshAll, saveSettings, updateEntry, markSeen, openUrl, buildCsv,
    createList, deleteList, setActiveList, exportList, importList, importMods, installUpdate, installAll, restoreUpdate, prismImport, setPrismPath,
    getChangelog, getDependencies, getContents,
  };
}

module.exports = { createHandlers, isAllowedExternalUrl };
