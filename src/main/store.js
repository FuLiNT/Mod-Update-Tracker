'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { gameById, allGames, cleanGames } = require('../shared/games');

// Written encrypted when a codec is available, as <name>Enc.
const SECRETS = ['curseforgeApiKey', 'steamApiKey', 'modioApiKey'];
const homeLists = (added) => allGames(added).map((g) => ({ id: g.home, name: '', game: g.id }));

function defaultData() {
  return {
    settings: {
      language: 'en', curseforgeApiKey: '', steamApiKey: '', modioApiKey: '', modioApiPath: '', theme: 'dark', autoRefresh: true, background: false, checkHours: 6, startWithWindows: false, prismPath: '', searchMode: 'scroll', tableSort: 'lastUpdate', layout: 'table', effects: true, ambient: true, glass: true, ageDots: true, charts: true, stagger: true, countUp: true, topButton: true, accent: 'game', toasts: true, progress: true, density: 'comfortable', textSize: 'normal', corners: 'normal',
    },
    lists: homeLists(), games: [], gameOrder: [],
    activeList: 'main',
    lastList: {},
    entries: [],
    creators: [],
    lastCheckedAt: null,
  };
}

// Fill fields added after v0.1 so older data files keep working.
function normalizeEntry(entry) {
  if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) return entry;
  // Fields of the removed video-tracking feature are dropped on load.
  const { status, filmedAt, installed, ...kept } = entry;
  const lists = Array.isArray(entry.lists) && entry.lists.length ? entry.lists : ['main'];
  // Installs are per list. An old single install can only be placed when there is one
  // list; otherwise its folder is a guess, and the user imports it again.
  const installs = kept.installs || (installed && lists.length === 1 ? { [lists[0]]: installed } : {});
  return {
    stats: null,
    url: null,
    isNew: false,
    note: '',
    ...kept,
    installs,
    history: Array.isArray(entry.history) ? entry.history : [],
    compat: Array.isArray(entry.compat) ? entry.compat : [],
    lists,
  };
}

function mergeWithDefaults(loaded) {
  const defaults = defaultData();
  if (loaded === null || typeof loaded !== 'object' || Array.isArray(loaded)) {
    return defaults;
  }
  const settings =
    loaded.settings && typeof loaded.settings === 'object' && !Array.isArray(loaded.settings)
      ? loaded.settings
      : {};
  const saved = Array.isArray(loaded.lists)
    ? loaded.lists.filter((l) => l && typeof l.id === 'string')
    : [];
  // Every game keeps its home list; lists from before there were games are Minecraft's.
  const games = cleanGames(loaded.games);
  const home = homeLists(games).map((h) => ({ ...h, ...saved.find((l) => l.id === h.id), game: h.game }));
  const others = saved.filter((l) => !home.some((h) => h.id === l.id)).map((l) => ({ ...l, game: gameById(l.game, games).id }));
  const lists = [...home, ...others];
  return {
    settings: { ...defaults.settings, ...settings },
    lists,
    games,
    activeList: lists.some((l) => l.id === loaded.activeList) ? loaded.activeList : 'main',
    lastList: loaded.lastList && typeof loaded.lastList === 'object' ? loaded.lastList : {},
    gameOrder: (Array.isArray(loaded.gameOrder) ? loaded.gameOrder : []).filter((id) => typeof id === 'string'),
    entries: Array.isArray(loaded.entries) ? loaded.entries.map(normalizeEntry) : defaults.entries,
    creators: Array.isArray(loaded.creators)
      ? loaded.creators.filter((c) => c && typeof c.id === 'string').map((c) => ({ ...c, projects: Array.isArray(c.projects) ? c.projects : [] }))
      : [],
    lastCheckedAt: loaded.lastCheckedAt === undefined ? defaults.lastCheckedAt : loaded.lastCheckedAt,
  };
}

/**
 * @param {string} filePath
 * @param {{encrypt(text: string): string, decrypt(blob: string): string}} [codec]
 *   When given, the API keys are written encrypted (as curseforgeApiKeyEnc, steamApiKeyEnc).
 */
function createStore(filePath, codec) {
  function decryptKeys(data) {
    for (const name of SECRETS) {
      const blob = data.settings[`${name}Enc`];
      if (!codec || !blob) continue;
      try {
        data.settings[name] = codec.decrypt(blob);
        delete data.settings[`${name}Enc`];
      } catch (err) {
        data.settings[name] = ''; // keep the blob; it may decrypt later
      }
    }
    return data;
  }

  function encryptKeys(data) {
    if (!codec || !data.settings) return data;
    const settings = { ...data.settings };
    for (const name of SECRETS) {
      if (!settings[name]) continue;
      settings[`${name}Enc`] = codec.encrypt(settings[name]);
      settings[name] = '';
    }
    return { ...data, settings };
  }

  function load() {
    let text;
    try {
      text = fs.readFileSync(filePath, 'utf8');
    } catch (err) {
      if (err.code === 'ENOENT') {
        return defaultData();
      }
      throw err;
    }

    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch (err) {
      // Keep the corrupt file for inspection, overwriting any previous backup.
      fs.renameSync(filePath, filePath + '.bak');
      return defaultData();
    }
    return decryptKeys(mergeWithDefaults(parsed));
  }

  function save(data) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const tmpPath = filePath + '.tmp';
    fs.writeFileSync(tmpPath, JSON.stringify(encryptKeys(data), null, 2), 'utf8');
    fs.renameSync(tmpPath, filePath);
  }

  return { load, save };
}

module.exports = { createStore, defaultData, normalizeEntry, mergeWithDefaults };
