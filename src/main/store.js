'use strict';

const fs = require('node:fs');
const path = require('node:path');

function defaultData() {
  return {
    settings: { language: 'en', curseforgeApiKey: '', theme: 'dark', autoRefresh: true },
    entries: [],
    lastCheckedAt: null,
  };
}

// Fill fields added after v0.1 so older data files keep working.
function normalizeEntry(entry) {
  if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) return entry;
  return {
    history: [],
    stats: null,
    url: null,
    isNew: false,
    status: 'none',
    note: '',
    ...entry,
    history: Array.isArray(entry.history) ? entry.history : [],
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
  return {
    settings: { ...defaults.settings, ...settings },
    entries: Array.isArray(loaded.entries) ? loaded.entries.map(normalizeEntry) : defaults.entries,
    lastCheckedAt: loaded.lastCheckedAt === undefined ? defaults.lastCheckedAt : loaded.lastCheckedAt,
  };
}

function createStore(filePath) {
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
    return mergeWithDefaults(parsed);
  }

  function save(data) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const tmpPath = filePath + '.tmp';
    fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
    fs.renameSync(tmpPath, filePath);
  }

  return { load, save };
}

module.exports = { createStore, defaultData, normalizeEntry };
