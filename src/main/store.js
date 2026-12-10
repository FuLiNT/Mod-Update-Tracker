'use strict';

const fs = require('node:fs');
const path = require('node:path');

function defaultData() {
  return {
    settings: {
      language: 'en', curseforgeApiKey: '', theme: 'dark', autoRefresh: true, background: false, checkHours: 6, startWithWindows: false, prismPath: '', searchMode: 'scroll', tableSort: 'lastUpdate',
    },
    lists: [{ id: 'main', name: '' }],
    activeList: 'main',
    entries: [],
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
  const lists = Array.isArray(loaded.lists)
    ? loaded.lists.filter((l) => l && typeof l.id === 'string')
    : [];
  if (!lists.some((l) => l.id === 'main')) lists.unshift(defaults.lists[0]);
  return {
    settings: { ...defaults.settings, ...settings },
    lists,
    activeList: lists.some((l) => l.id === loaded.activeList) ? loaded.activeList : 'main',
    entries: Array.isArray(loaded.entries) ? loaded.entries.map(normalizeEntry) : defaults.entries,
    lastCheckedAt: loaded.lastCheckedAt === undefined ? defaults.lastCheckedAt : loaded.lastCheckedAt,
  };
}

/**
 * @param {string} filePath
 * @param {{encrypt(text: string): string, decrypt(blob: string): string}} [codec]
 *   When given, the CurseForge key is written encrypted (as curseforgeApiKeyEnc).
 */
function createStore(filePath, codec) {
  function decryptKey(data) {
    const blob = data.settings.curseforgeApiKeyEnc;
    if (!codec || !blob) return data;
    try {
      data.settings.curseforgeApiKey = codec.decrypt(blob);
      delete data.settings.curseforgeApiKeyEnc;
    } catch (err) {
      data.settings.curseforgeApiKey = ''; // keep the blob; it may decrypt later
    }
    return data;
  }

  function encryptKey(data) {
    const key = data.settings && data.settings.curseforgeApiKey;
    if (!codec || !key) return data;
    const settings = { ...data.settings, curseforgeApiKey: '', curseforgeApiKeyEnc: codec.encrypt(key) };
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
    return decryptKey(mergeWithDefaults(parsed));
  }

  function save(data) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const tmpPath = filePath + '.tmp';
    fs.writeFileSync(tmpPath, JSON.stringify(encryptKey(data), null, 2), 'utf8');
    fs.renameSync(tmpPath, filePath);
  }

  return { load, save };
}

module.exports = { createStore, defaultData, normalizeEntry };
