'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createStore } = require('../src/main/store');
const { createHandlers } = require('../src/main/handlers');
const { makeError } = require('../src/main/sources/errors');

const NOW = new Date('2026-01-02T03:04:05.000Z');

function setup(fetchFn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mut-handlers-'));
  const store = createStore(path.join(dir, 'data.json'));
  const handlers = createHandlers({ store, fetchFn, now: () => NOW });
  return { store, handlers, dir };
}

function jsonResponse(body) {
  return { ok: true, status: 200, json: async () => body };
}

// Fake Modrinth: version list for any project; date derived from project id.
function fakeFetch(dates) {
  const calls = [];
  const fn = async (url) => {
    calls.push(url);
    const m = /project\/([^/]+)\/version/.exec(url);
    if (m && dates[m[1]]) {
      return jsonResponse([
        { name: 'v1', version_number: '1', date_published: dates[m[1]], game_versions: ['1.20'], version_type: 'release' },
      ]);
    }
    return jsonResponse([]);
  };
  fn.calls = calls;
  return fn;
}

const result = (projectId) => ({
  source: 'modrinth', projectId, name: projectId, kind: 'mod', summary: '', iconUrl: null,
});

test('getState returns defaults for empty store', async () => {
  const { handlers } = setup(fakeFetch({}));
  const data = await handlers.getState();
  assert.deepEqual(data.entries, []);
  assert.equal(data.settings.language, 'en');
});

test('getState sorts entries latest-desc', async () => {
  const { handlers, store } = setup(fakeFetch({}));
  const d = store.load();
  d.entries = [
    { id: 'a', latest: { publishedAt: '2025-01-01T00:00:00Z' } },
    { id: 'b', latest: { publishedAt: '2026-01-01T00:00:00Z' } },
    { id: 'c', latest: null },
  ];
  store.save(d);
  const data = await handlers.getState();
  assert.deepEqual(data.entries.map((e) => e.id), ['b', 'a', 'c']);
});

test('addEntry adds, refreshes only the new entry, persists, sorted', async () => {
  const fetchFn = fakeFetch({ old: '2025-01-01T00:00:00Z', fresh: '2026-01-01T00:00:00Z' });
  const { handlers, store } = setup(fetchFn);
  await handlers.addEntry(result('old'));
  const callsAfterFirst = fetchFn.calls.length;
  const data = await handlers.addEntry(result('fresh'));
  assert.deepEqual(data.entries.map((e) => e.id), ['modrinth:fresh', 'modrinth:old']);
  assert.ok(fetchFn.calls.slice(callsAfterFirst).every((u) => u.includes('fresh')));
  assert.ok(fetchFn.calls.length > callsAfterFirst);
  assert.equal(store.load().entries.length, 2);
  assert.ok(data.entries[0].latest);
});

test('addEntry ignores duplicate id', async () => {
  const fetchFn = fakeFetch({ x: '2026-01-01T00:00:00Z' });
  const { handlers } = setup(fetchFn);
  await handlers.addEntry(result('x'));
  const n = fetchFn.calls.length;
  const data = await handlers.addEntry(result('x'));
  assert.equal(data.entries.length, 1);
  assert.equal(fetchFn.calls.length, n);
});

test('removeEntry removes by id and persists', async () => {
  const { handlers, store } = setup(fakeFetch({}));
  await handlers.addEntry(result('a'));
  await handlers.addEntry(result('b'));
  const data = await handlers.removeEntry('modrinth:a');
  assert.deepEqual(data.entries.map((e) => e.id), ['modrinth:b']);
  assert.deepEqual(store.load().entries.map((e) => e.id), ['modrinth:b']);
});

test('refreshAll sets lastCheckedAt and persists', async () => {
  const { handlers, store } = setup(fakeFetch({ a: '2026-01-01T00:00:00Z' }));
  await handlers.addEntry(result('a'));
  const data = await handlers.refreshAll();
  assert.equal(data.lastCheckedAt, NOW.toISOString());
  assert.equal(store.load().lastCheckedAt, NOW.toISOString());
  assert.equal(data.entries[0].checkedAt, NOW.toISOString());
});

test('saveSettings persists only language and trimmed key', async () => {
  const { handlers, store } = setup(fakeFetch({}));
  const data = await handlers.saveSettings({ language: 'tr', curseforgeApiKey: '  abc  ', evil: 1 });
  assert.deepEqual(data.settings, { language: 'tr', curseforgeApiKey: 'abc' });
  assert.deepEqual(store.load().settings, { language: 'tr', curseforgeApiKey: 'abc' });
  const bad = await handlers.saveSettings({ language: 'fr', curseforgeApiKey: 42 });
  assert.equal(bad.settings.language, 'en');
  assert.equal(bad.settings.curseforgeApiKey, '');
});

test('search returns results on success', async () => {
  const fetchFn = async () => jsonResponse({ hits: [] });
  const { handlers } = setup(fetchFn);
  const out = await handlers.search('jei', 'mod', 'modrinth');
  assert.ok(Array.isArray(out.results));
});

test('search returns error code when source throws', async () => {
  const fetchFn = async () => { throw makeError('NETWORK', 'down'); };
  const { handlers } = setup(fetchFn);
  assert.deepEqual(await handlers.search('jei', 'mod', 'modrinth'), { error: 'NETWORK' });
  const plain = setup(async () => ({ ok: true, status: 200, json: async () => { throw new Error('bad json'); } }));
  assert.deepEqual(await plain.handlers.search('jei', 'mod', 'modrinth'), { error: 'UNKNOWN' });
});

test('search validates source and kind', async () => {
  const calls = [];
  const fetchFn = async (url) => { calls.push(url); return jsonResponse({ hits: [] }); };
  const { handlers } = setup(fetchFn);
  assert.deepEqual(await handlers.search('jei', 'mod', 'bogus'), { error: 'UNKNOWN' });
  assert.equal(calls.length, 0);
  const out = await handlers.search('jei', 'weird', 'modrinth');
  assert.ok(out.results);
  assert.ok(decodeURIComponent(calls[0]).includes('project_type:mod'));
});
