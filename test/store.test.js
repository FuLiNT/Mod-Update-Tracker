'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { createStore, defaultData } = require('../src/main/store');

function withTempDir(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mut-store-'));
  try {
    fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('load on missing file returns defaults', () => {
  withTempDir((dir) => {
    const store = createStore(path.join(dir, 'data.json'));
    assert.deepEqual(store.load(), {
      settings: { language: 'en', curseforgeApiKey: '', steamApiKey: '', modioApiKey: '', modioApiPath: '', theme: 'dark', autoRefresh: true, background: false, checkHours: 6, startWithWindows: false, prismPath: '', searchMode: 'scroll', tableSort: 'lastUpdate', layout: 'table', effects: true, ambient: true, glass: true, ageDots: true, charts: true, stagger: true, countUp: true, topButton: true, accent: 'game', toasts: true, progress: true, density: 'comfortable', textSize: 'normal', corners: 'normal' },
      lists: [{ id: 'main', name: '', game: 'minecraft' }, { id: 'terraria', name: '', game: 'terraria' }, { id: 'zomboid', name: '', game: 'zomboid' }],
      games: [], gameOrder: [], lastList: {},
      activeList: 'main',
      entries: [],
      creators: [],
      lastCheckedAt: null,
    });
  });
});

test('defaultData returns a fresh object each call', () => {
  const a = defaultData();
  a.entries.push({ id: 1 });
  assert.deepEqual(defaultData().entries, []);
});

test('save then load round-trips', () => {
  withTempDir((dir) => {
    const store = createStore(path.join(dir, 'data.json'));
    const data = {
      settings: { language: 'tr', curseforgeApiKey: 'k', steamApiKey: 's', modioApiKey: 'm', modioApiPath: '', theme: 'light', autoRefresh: false, background: true, checkHours: 3, startWithWindows: true, prismPath: '', searchMode: 'scroll', tableSort: 'lastUpdate', layout: 'table', effects: true, ambient: true, glass: true, ageDots: true, charts: true, stagger: true, countUp: true, topButton: true, accent: 'game', toasts: true, progress: true, density: 'comfortable', textSize: 'normal', corners: 'normal' },
      lists: [{ id: 'main', name: '', game: 'minecraft' }, { id: 'terraria', name: '', game: 'terraria' }, { id: 'zomboid', name: '', game: 'zomboid' }, { id: 'list-1', name: 'Server', game: 'minecraft' }],
      games: [], gameOrder: [], lastList: { minecraft: 'list-1' },
      activeList: 'list-1',
      entries: [{ id: 'a', history: [], stats: null, url: null, isNew: true, note: 'n', installs: {}, compat: [], lists: ['list-1'] }],
      creators: [],
      lastCheckedAt: '2026-01-01T00:00:00.000Z',
    };
    store.save(data);
    assert.deepEqual(store.load(), data);
  });
});

test('save creates missing parent directory and leaves no .tmp', () => {
  withTempDir((dir) => {
    const file = path.join(dir, 'nested', 'deeper', 'data.json');
    const store = createStore(file);
    store.save(defaultData());
    assert.ok(fs.existsSync(file));
    assert.equal(fs.existsSync(file + '.tmp'), false);
  });
});

test('corrupt file is backed up to .bak and defaults returned', () => {
  withTempDir((dir) => {
    const file = path.join(dir, 'data.json');
    fs.writeFileSync(file, '{not json');
    fs.writeFileSync(file + '.bak', 'old backup');
    const store = createStore(file);
    assert.deepEqual(store.load(), defaultData());
    assert.equal(fs.readFileSync(file + '.bak', 'utf8'), '{not json');
    assert.equal(fs.existsSync(file), false);
  });
});

test('missing nested fields are filled from defaults', () => {
  withTempDir((dir) => {
    const file = path.join(dir, 'data.json');
    fs.writeFileSync(file, JSON.stringify({ entries: [{ id: 'x' }] }));
    const store = createStore(file);
    assert.deepEqual(store.load(), {
      settings: { language: 'en', curseforgeApiKey: '', steamApiKey: '', modioApiKey: '', modioApiPath: '', theme: 'dark', autoRefresh: true, background: false, checkHours: 6, startWithWindows: false, prismPath: '', searchMode: 'scroll', tableSort: 'lastUpdate', layout: 'table', effects: true, ambient: true, glass: true, ageDots: true, charts: true, stagger: true, countUp: true, topButton: true, accent: 'game', toasts: true, progress: true, density: 'comfortable', textSize: 'normal', corners: 'normal' },
      lists: [{ id: 'main', name: '', game: 'minecraft' }, { id: 'terraria', name: '', game: 'terraria' }, { id: 'zomboid', name: '', game: 'zomboid' }],
      games: [], gameOrder: [], lastList: {},
      activeList: 'main',
      entries: [{ id: 'x', history: [], stats: null, url: null, isNew: false, note: '', installs: {}, compat: [], lists: ['main'] }],
      creators: [],
      lastCheckedAt: null,
    });

    fs.writeFileSync(file, JSON.stringify({ settings: { curseforgeApiKey: 'z' }, entries: 'bad' }));
    const loaded = store.load();
    assert.deepEqual(loaded.settings, { language: 'en', curseforgeApiKey: 'z', steamApiKey: '', modioApiKey: '', modioApiPath: '', theme: 'dark', autoRefresh: true, background: false, checkHours: 6, startWithWindows: false, prismPath: '', searchMode: 'scroll', tableSort: 'lastUpdate', layout: 'table', effects: true, ambient: true, glass: true, ageDots: true, charts: true, stagger: true, countUp: true, topButton: true, accent: 'game', toasts: true, progress: true, density: 'comfortable', textSize: 'normal', corners: 'normal' });
    assert.deepEqual(loaded.entries, []);
  });
});

test('non-ENOENT read errors are rethrown', () => {
  withTempDir((dir) => {
    // A directory at the file path makes readFileSync fail with EISDIR.
    const file = path.join(dir, 'data.json');
    fs.mkdirSync(file);
    const store = createStore(file);
    assert.throws(() => store.load(), { code: 'EISDIR' });
  });
});
