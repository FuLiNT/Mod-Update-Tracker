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

// ---- Fix round 1: concurrency and validation ----

function deferred() {
  let resolve;
  const promise = new Promise((r) => { resolve = r; });
  return { promise, resolve };
}

// Fetch that blocks requests for `blockId` until released.
function blockingFetch(dates, blockId) {
  const gate = deferred();
  const started = deferred();
  const inner = fakeFetch(dates);
  const fn = async (url, init) => {
    if (url.includes(`project/${blockId}/`)) {
      started.resolve();
      await gate.promise;
    }
    return inner(url, init);
  };
  fn.gate = gate;
  fn.started = started.promise;
  return fn;
}

test('refreshAll mid-flight does not revert remove, add, or settings changes', async () => {
  const dates = { a: '2026-01-01T00:00:00Z', b: '2026-02-01T00:00:00Z', c: '2026-03-01T00:00:00Z' };
  const fetchFn = blockingFetch(dates, 'a');
  const { handlers, store } = setup(fetchFn);
  await handlers.addEntry(result('b'));
  // Seed 'a' directly so adding it does not block on the gate.
  const seeded = store.load();
  seeded.entries.push({
    id: 'modrinth:a', source: 'modrinth', projectId: 'a', name: 'a', kind: 'mod',
    iconUrl: null, latest: null, error: null, checkedAt: null,
  });
  store.save(seeded);

  const refresh = handlers.refreshAll();
  await fetchFn.started;
  await handlers.removeEntry('modrinth:b');
  await handlers.addEntry(result('c'));
  await handlers.saveSettings({ language: 'tr', curseforgeApiKey: 'newkey' });
  fetchFn.gate.resolve();
  const data = await refresh;

  const ids = data.entries.map((e) => e.id).sort();
  assert.deepEqual(ids, ['modrinth:a', 'modrinth:c']);
  assert.equal(data.entries.find((e) => e.id === 'modrinth:a').latest.publishedAt, dates.a);
  assert.deepEqual(data.settings, { language: 'tr', curseforgeApiKey: 'newkey' });
  assert.equal(data.lastCheckedAt, NOW.toISOString());
  const persisted = store.load();
  assert.deepEqual(persisted.entries.map((e) => e.id).sort(), ['modrinth:a', 'modrinth:c']);
  assert.equal(persisted.settings.curseforgeApiKey, 'newkey');
});

test('concurrent addEntry calls both persist', async () => {
  const { handlers, store } = setup(fakeFetch({ a: '2026-01-01T00:00:00Z', b: '2026-02-01T00:00:00Z' }));
  await Promise.all([handlers.addEntry(result('a')), handlers.addEntry(result('b'))]);
  assert.deepEqual(store.load().entries.map((e) => e.id).sort(), ['modrinth:a', 'modrinth:b']);
});

test('addEntry rejects invalid input without throwing or writing', async () => {
  const { handlers, store, dir } = setup(fakeFetch({}));
  const file = path.join(dir, 'data.json');
  for (const bad of [
    null, 'str', 42, [],
    { ...result('x'), source: 'evil' },
    { ...result('x'), name: '   ' },
    { ...result('x'), projectId: 5 },
    { ...result('x'), projectId: '' },
  ]) {
    const data = await handlers.addEntry(bad);
    assert.deepEqual(data.entries, []);
  }
  assert.equal(fs.existsSync(file), false);
  assert.deepEqual(store.load().entries, []);
});

test('addEntry coerces kind, summary, iconUrl', async () => {
  const { handlers } = setup(fakeFetch({}));
  const data = await handlers.addEntry({ ...result('x'), kind: 'weird', summary: 7, iconUrl: 9 });
  assert.equal(data.entries[0].kind, 'mod');
  assert.equal(data.entries[0].iconUrl, null);
  const pack = await handlers.addEntry({ ...result('y'), kind: 'modpack', iconUrl: 'https://i/x.png' });
  const y = pack.entries.find((e) => e.id === 'modrinth:y');
  assert.equal(y.kind, 'modpack');
  assert.equal(y.iconUrl, 'https://i/x.png');
});

test('removeEntry with non-string id returns data without saving', async () => {
  const { handlers, dir } = setup(fakeFetch({}));
  const data = await handlers.removeEntry({ id: 1 });
  assert.deepEqual(data.entries, []);
  assert.equal(fs.existsSync(path.join(dir, 'data.json')), false);
});
