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

test('saveSettings persists only known settings, trims the key', async () => {
  const { handlers, store } = setup(fakeFetch({}));
  const data = await handlers.saveSettings({ language: 'tr', curseforgeApiKey: '  abc  ', evil: 1 });
  assert.deepEqual(data.settings, { language: 'tr', curseforgeApiKey: 'abc', steamApiKey: '', modioApiKey: '', modioApiPath: '', theme: 'dark', autoRefresh: true, background: false, checkHours: 6, startWithWindows: false, prismPath: '', searchMode: 'scroll', tableSort: 'lastUpdate', layout: 'table', effects: true, ambient: true, glass: true, ageDots: true, charts: true, stagger: true, countUp: true, topButton: true, accent: 'game', toasts: true, progress: true, density: 'comfortable', textSize: 'normal', corners: 'normal' });
  assert.deepEqual(store.load().settings, { language: 'tr', curseforgeApiKey: 'abc', steamApiKey: '', modioApiKey: '', modioApiPath: '', theme: 'dark', autoRefresh: true, background: false, checkHours: 6, startWithWindows: false, prismPath: '', searchMode: 'scroll', tableSort: 'lastUpdate', layout: 'table', effects: true, ambient: true, glass: true, ageDots: true, charts: true, stagger: true, countUp: true, topButton: true, accent: 'game', toasts: true, progress: true, density: 'comfortable', textSize: 'normal', corners: 'normal' });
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
  assert.deepEqual(data.settings, { language: 'tr', curseforgeApiKey: 'newkey', steamApiKey: '', modioApiKey: '', modioApiPath: '', theme: 'dark', autoRefresh: true, background: false, checkHours: 6, startWithWindows: false, prismPath: '', searchMode: 'scroll', tableSort: 'lastUpdate', layout: 'table', effects: true, ambient: true, glass: true, ageDots: true, charts: true, stagger: true, countUp: true, topButton: true, accent: 'game', toasts: true, progress: true, density: 'comfortable', textSize: 'normal', corners: 'normal' });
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

test('refreshAll flags an entry as new only when a newer release appears', async () => {
  const dates = { a: '2026-01-01T00:00:00Z' };
  const { handlers } = setup(fakeFetch(dates));
  const added = await handlers.addEntry(result('a'));
  assert.equal(added.entries[0].isNew, false);
  assert.equal((await handlers.refreshAll()).entries[0].isNew, false); // same release
  dates.a = '2026-02-01T00:00:00Z';
  assert.equal((await handlers.refreshAll()).entries[0].isNew, true);
  dates.a = '2026-02-01T00:00:00Z';
  assert.equal((await handlers.refreshAll()).entries[0].isNew, true); // stays until seen
});

test('first release of a previously empty entry is not flagged new', async () => {
  const dates = {};
  const { handlers } = setup(fakeFetch(dates));
  await handlers.addEntry(result('a'));
  dates.a = '2026-02-01T00:00:00Z';
  assert.equal((await handlers.refreshAll()).entries[0].isNew, false);
});

test('markSeen clears one entry or all', async () => {
  const dates = { a: '2026-01-01T00:00:00Z', b: '2026-01-01T00:00:00Z' };
  const { handlers, store } = setup(fakeFetch(dates));
  await handlers.addEntry(result('a'));
  await handlers.addEntry(result('b'));
  dates.a = '2026-02-01T00:00:00Z';
  dates.b = '2026-02-01T00:00:00Z';
  await handlers.refreshAll();
  const one = await handlers.markSeen('modrinth:a');
  assert.deepEqual(one.entries.map((e) => [e.id, e.isNew]).sort(), [['modrinth:a', false], ['modrinth:b', true]]);
  const all = await handlers.markSeen('all');
  assert.ok(all.entries.every((e) => e.isNew === false));
  assert.ok(store.load().entries.every((e) => e.isNew === false));
  assert.equal((await handlers.markSeen(42)).entries.length, 2);
});

test('refreshAll stores history, stats and page link', async () => {
  const fetchFn = async (url) => {
    if (url.endsWith('/version')) {
      return jsonResponse([
        { version_number: '2', date_published: '2026-02-01T00:00:00Z', game_versions: ['1.21'], version_type: 'release' },
        { version_number: '1', date_published: '2026-01-01T00:00:00Z', game_versions: ['1.20.1'], version_type: 'release' },
      ]);
    }
    return jsonResponse({ downloads: 99, followers: 7 });
  };
  const { handlers } = setup(fetchFn);
  const [entry] = (await handlers.addEntry(result('a'))).entries;
  assert.equal(entry.history.length, 2);
  assert.deepEqual(entry.stats, { downloads: 99, followers: 7 });
  assert.equal(entry.url, 'https://modrinth.com/project/a');
});

test('updateEntry changes only the note, validated', async () => {
  const { handlers, store } = setup(fakeFetch({ a: '2026-01-01T00:00:00Z' }));
  await handlers.addEntry(result('a'));
  const data = await handlers.updateEntry('modrinth:a', { note: 'done', name: 'hacked', id: 'zzz' });
  assert.equal(data.entries[0].note, 'done');
  assert.equal(data.entries[0].note, 'done');
  assert.equal(data.entries[0].name, 'a');
  assert.equal(data.entries[0].id, 'modrinth:a');
  const bad = await handlers.updateEntry('modrinth:a', { note: 5 });
  assert.equal(bad.entries[0].note, 'done'); // invalid values leave the field alone
  assert.equal(bad.entries[0].note, 'done');
  const long = await handlers.updateEntry('modrinth:a', { note: 'x'.repeat(5000) });
  assert.equal(long.entries[0].note.length, 1000);
  assert.equal(store.load().entries[0].note.length, 1000);
  assert.equal((await handlers.updateEntry(7, {})).entries.length, 1);
  assert.equal((await handlers.updateEntry('modrinth:nope', { note: 'x' })).entries.length, 1);
});

test('saveSettings validates theme and autoRefresh, keeping the old value when invalid', async () => {
  const { handlers } = setup(fakeFetch({}));
  const set = await handlers.saveSettings({ language: 'en', curseforgeApiKey: '', theme: 'light', autoRefresh: false });
  assert.equal(set.settings.theme, 'light');
  assert.equal(set.settings.autoRefresh, false);
  const bad = await handlers.saveSettings({ language: 'en', curseforgeApiKey: '', theme: 'neon', autoRefresh: 'yes' });
  assert.equal(bad.settings.theme, 'light');
  assert.equal(bad.settings.autoRefresh, false);
});

test('openUrl only opens https links to modrinth.com and curseforge.com', async () => {
  const opened = [];
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mut-open-'));
  const handlers = createHandlers({
    store: createStore(path.join(dir, 'data.json')),
    fetchFn: fakeFetch({}),
    now: () => NOW,
    openExternal: async (url) => { opened.push(url); },
  });
  for (const ok of ['https://modrinth.com/project/x', 'https://www.curseforge.com/minecraft/mc-mods/y']) {
    assert.equal(await handlers.openUrl(ok), true);
  }
  for (const bad of [
    'http://modrinth.com/x', 'https://evil.com/', 'https://modrinth.com.evil.com/', 'file:///C:/x',
    'https://user:pw@modrinth.com/', 'javascript:alert(1)', 'nonsense', 5, null,
  ]) {
    assert.equal(await handlers.openUrl(bad), false, String(bad));
  }
  assert.deepEqual(opened, ['https://modrinth.com/project/x', 'https://www.curseforge.com/minecraft/mc-mods/y']);
});

test('buildCsv exports the stored entries', async () => {
  const { handlers } = setup(fakeFetch({ a: '2026-01-01T00:00:00Z' }));
  await handlers.addEntry(result('a'));
  const csv = await handlers.buildCsv();
  assert.equal(csv.trim().split('\r\n').length, 2);
  assert.ok(csv.includes('a,mod,modrinth,2026-01-01T00:00:00Z,1,1.20,release'));
});

test('search passes a valid sort through and falls back to relevance', async () => {
  const urls = [];
  const fetchFn = async (url) => { urls.push(url); return jsonResponse({ hits: [] }); };
  const { handlers } = setup(fetchFn);
  await handlers.search('', 'modpack', 'modrinth', 'downloads');
  await handlers.search('jei', 'mod', 'modrinth', 'nonsense');
  assert.ok(urls[0].includes('index=downloads'));
  assert.ok(urls[1].includes('index=relevance'));
});

test('search validates the paging offset', async () => {
  const urls = [];
  const fetchFn = async (url) => { urls.push(url); return jsonResponse({ hits: [] }); };
  const { handlers } = setup(fetchFn);
  await handlers.search('jei', 'mod', 'modrinth', 'relevance', 40);
  for (const bad of [-5, 1.5, '20', NaN, null, undefined]) await handlers.search('jei', 'mod', 'modrinth', 'relevance', bad);
  await handlers.search('jei', 'mod', 'modrinth', 'relevance', 10 ** 9);
  assert.ok(urls[0].includes('offset=40'));
  for (const u of urls.slice(1, 7)) assert.ok(u.includes('offset=0'), u);
  assert.ok(urls[7].includes('offset=5000'));
});
