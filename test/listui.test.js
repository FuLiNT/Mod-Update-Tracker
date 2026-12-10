'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const modrinth = require('../src/main/sources/modrinth');
const cf = require('../src/main/sources/curseforge');
const { isStale } = require('../src/shared/insights');
const { createStore } = require('../src/main/store');
const { createHandlers } = require('../src/main/handlers');

const json = (body) => ({ ok: true, status: 200, json: async () => body });

function setup() {
  const urls = [];
  const fetchFn = async (url) => {
    urls.push(url);
    if (url.includes('/search?')) return json({ hits: [], data: [] });
    return json(url.endsWith('/version') ? [{ id: 'v', version_number: '1', date_published: '2026-01-01T00:00:00Z' }] : {});
  };
  const store = createStore(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mut-list-')), 'd.json'));
  return { handlers: createHandlers({ store, fetchFn, now: () => new Date('2026-12-10T00:00:00Z') }), store, urls };
}

const hit = (id) => ({ source: 'modrinth', projectId: id, name: id, kind: 'mod', summary: '', iconUrl: null });

test('search asks both sites for the requested page size', async () => {
  const urls = [];
  const fetchFn = async (url) => { urls.push(url); return json({}); };
  await modrinth.search('x', 'mod', fetchFn, 'relevance', 50, 50);
  await cf.search('x', 'mod', 'k', fetchFn, 'relevance', 50, 50);
  assert.ok(urls[0].includes('limit=50&offset=50'), urls[0]);
  assert.ok(urls[1].includes('pageSize=50&index=50'), urls[1]);
});

test('the search handler allows pages of 20 or 50 only', async () => {
  const { handlers, urls } = setup();
  await handlers.search('x', 'mod', 'modrinth', 'relevance', 0, 50);
  await handlers.search('x', 'mod', 'modrinth', 'relevance', 0, 5000);
  assert.ok(urls[0].includes('limit=50'), urls[0]);
  assert.ok(urls[1].includes('limit=20'), urls[1]);
});

test('addMany tracks every valid result once, at most 50 per call', async () => {
  const { handlers } = setup();
  let data = await handlers.addMany([hit('a'), hit('b'), hit('a'), null, { source: 'evil', projectId: 'z', name: 'z' }]);
  assert.deepEqual(data.entries.map((e) => e.projectId).sort(), ['a', 'b']);
  assert.equal(data.entries[0].latest.versionName, '1');
  data = await handlers.addMany(Array.from({ length: 80 }, (_, i) => hit(`n${i}`)));
  assert.equal(data.entries.length, 52);
  assert.equal((await handlers.addMany('nope')).entries.length, 52);
});

test('removeMany drops the entries from the active list only', async () => {
  const { handlers } = setup();
  await handlers.addMany([hit('a'), hit('b'), hit('c')]);
  await handlers.createList('Other');
  await handlers.addEntry(hit('a'));
  await handlers.setActiveList('main');
  const data = await handlers.removeMany(['modrinth:a', 'modrinth:b', 5]);
  assert.deepEqual(data.entries.map((e) => [e.projectId, e.lists]).sort(), [['a', ['list-1']], ['c', ['main']]]);
});

test('isStale: only a known last release older than a year', () => {
  const now = new Date('2026-12-10T00:00:00Z');
  const entry = (publishedAt) => ({ latest: { publishedAt } });
  assert.equal(isStale(entry('2025-12-01T00:00:00Z'), now), true);
  assert.equal(isStale(entry('2025-12-20T00:00:00Z'), now), false);
  assert.equal(isStale({ latest: null }, now), false);
  assert.equal(isStale(entry('garbage'), now), false);
});

test('search mode and table sort are saved settings, validated', async () => {
  const { handlers } = setup();
  let data = await handlers.getState();
  assert.equal(data.settings.searchMode, 'scroll');
  assert.equal(data.settings.tableSort, 'lastUpdate');
  data = await handlers.saveSettings({ searchMode: 'pages', tableSort: 'downloads' });
  assert.equal(data.settings.searchMode, 'pages');
  assert.equal(data.settings.tableSort, 'downloads');
  data = await handlers.saveSettings({ searchMode: 'x', tableSort: 'y' });
  assert.equal(data.settings.searchMode, 'pages');
  assert.equal(data.settings.tableSort, 'downloads');
});
