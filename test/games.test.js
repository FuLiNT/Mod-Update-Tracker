'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { makeGame, cleanGames, gameById } = require('../src/shared/games');
const { createStore, normalizeEntry } = require('../src/main/store');
const { createHandlers } = require('../src/main/handlers');
const { findGames } = require('../src/main/catalogue');

const json = (body) => ({ ok: true, status: 200, json: async () => body });
const RIM = 294100;

// Steam's store, Workshop and CurseForge's game list, as far as the catalogue asks.
function fakeWeb(log = []) {
  return async (url, init) => {
    log.push({ url, init });
    if (url.includes('/storesearch/')) {
      return json({ items: [{ type: 'app', id: RIM }, { type: 'app', id: 5 }, { type: 'sub', id: 9 }] });
    }
    const app = url.match(/appdetails\?appids=(\d+)/);
    if (app) {
      const id = app[1];
      const workshop = Number(id) === RIM;
      return json({ [id]: { success: true, data: { name: workshop ? 'RimWorld' : 'Other', header_image: 'https://img/x.jpg', categories: workshop ? [{ id: 30 }] : [{ id: 2 }] } } });
    }
    if (url.includes('GetPublishedFileDetails')) return json({ response: { publishedfiledetails: [{ result: 1, publishedfileid: '1234567', consumer_app_id: RIM }] } });
    if (url.includes('curseforge.com/v1/games')) return json({ data: [{ id: 1, name: 'World of Warcraft', assets: {} }, { id: 2, name: 'RimWorld', assets: {} }] });
    return { ok: false, status: 404, json: async () => ({}) };
  };
}

function app(fetchFn = fakeWeb()) {
  const store = createStore(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mut-gm-')), 'd.json'));
  const handlers = createHandlers({ store, fetchFn, now: () => new Date('2026-12-12T00:00:00Z') });
  return { store, handlers };
}

test('added games are built from their parts; built-in and unusable ones are refused', () => {
  assert.deepEqual(makeGame('steam', String(RIM), ' RimWorld '), { id: 'steam-294100', home: 'steam-294100', name: 'RimWorld', sources: ['steam'], steamAppId: RIM });
  assert.deepEqual(makeGame('curseforge', 1, 'WoW').sources, ['curseforge']);
  for (const bad of [['modrinth', 1, 'x'], ['steam', 'abc', 'x'], ['steam', 5, ''], ['steam', 1281930, 'Terraria'], ['curseforge', 432, 'Minecraft']]) {
    assert.equal(makeGame(...bad), null);
  }
  assert.equal(cleanGames([{ sources: ['steam'], steamAppId: 5, name: 'A', home: 'main', evil: 1 }, null, { sources: ['x'] }])[0].home, 'steam-5');
  assert.equal(gameById('nope', []).id, 'minecraft');
});

test('findGames keeps Steam games with a Workshop and adds CurseForge matches when a key is set', async () => {
  const plain = await findGames('rim', {}, fakeWeb());
  assert.deepEqual(plain.map((g) => [g.source, g.ref, g.name]), [['steam', RIM, 'RimWorld']]);
  const log = [];
  const both = await findGames('rim', { curseforgeApiKey: 'K' }, fakeWeb(log));
  assert.deepEqual(both.map((g) => g.source), ['steam', 'curseforge']);
  assert.equal(log.find((c) => c.url.includes('curseforge')).init.headers['x-api-key'], 'K');
});

test('findGames reads a Workshop or store link without searching', async () => {
  for (const text of ['https://steamcommunity.com/sharedfiles/filedetails/?id=1234567', `https://store.steampowered.com/app/${RIM}/RimWorld/`]) {
    const log = [];
    const games = await findGames(text, { curseforgeApiKey: 'K' }, fakeWeb(log));
    assert.deepEqual(games.map((g) => g.ref), [RIM]);
    assert.ok(!log.some((c) => /storesearch|curseforge/.test(c.url)));
  }
});

test('addGame opens the new tab once; removeGame takes its lists, entries and creators', async () => {
  const { store, handlers } = app();
  let res = await handlers.addGame({ source: 'steam', ref: RIM, name: 'RimWorld' });
  assert.equal(res.data.activeList, 'steam-294100');
  res = await handlers.addGame({ source: 'steam', ref: RIM, name: 'RimWorld' });
  assert.equal(res.data.games.length, 1);
  await handlers.createList('Mods two');
  const data = store.load();
  const listId = data.activeList;
  data.entries = [
    normalizeEntry({ id: 'steam:1', source: 'steam', projectId: '1', name: 'A', kind: 'mod', lists: ['steam-294100', listId] }),
    normalizeEntry({ id: 'modrinth:B', source: 'modrinth', projectId: 'B', name: 'B', kind: 'mod', lists: ['main'] }),
  ];
  data.creators = [{ id: 'steam-294100:steam:1', game: 'steam-294100', source: 'steam', creatorId: '1', name: 'x', projects: [] }];
  store.save(data);
  const after = await handlers.removeGame('steam-294100');
  assert.equal(after.activeList, 'main');
  assert.deepEqual(after.games, []);
  assert.deepEqual(after.entries.map((e) => e.id), ['modrinth:B']);
  assert.deepEqual(after.creators, []);
  assert.ok(!after.lists.some((l) => l.game === 'steam-294100'));
  assert.deepEqual((await handlers.removeGame('terraria')).lists.length, after.lists.length);
});

test('a backup carries added games', async () => {
  const a = app();
  await a.handlers.addGame({ source: 'steam', ref: RIM, name: 'RimWorld' });
  const data = a.store.load();
  data.entries = [normalizeEntry({ id: 'steam:1', source: 'steam', projectId: '1', name: 'A', kind: 'mod', lists: ['steam-294100'] })];
  a.store.save(data);
  const text = await a.handlers.exportBackup();
  const b = app();
  await b.handlers.importBackup(text);
  const merged = b.store.load();
  assert.deepEqual(merged.games.map((g) => g.id), ['steam-294100']);
  assert.ok(merged.lists.some((l) => l.id === 'steam-294100'));
  assert.deepEqual(merged.entries[0].lists, ['steam-294100']);
});

test('the game tabs keep the order they were dragged into', async () => {
  const { orderGames, GAMES } = require('../src/shared/games');
  assert.deepEqual(orderGames(GAMES, ['zomboid', 'minecraft']).map((x) => x.id), ['zomboid', 'minecraft', 'terraria']);
  const os = require('node:os');
  const fs = require('node:fs');
  const path = require('node:path');
  const store = require('../src/main/store').createStore(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mut-order-')), 'd.json'));
  const handlers = require('../src/main/handlers').createHandlers({ store, fetchFn: async () => null, now: () => new Date() });
  const data = await handlers.setGameOrder(['terraria', 'nope', 'terraria', 'minecraft']);
  assert.deepEqual(data.gameOrder, ['terraria', 'minecraft']);
  assert.deepEqual(store.load().gameOrder, ['terraria', 'minecraft']);
});
