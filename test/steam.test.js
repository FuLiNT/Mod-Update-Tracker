'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const steam = require('../src/main/sources/steam');
const { workshopIds, libraryFolders } = require('../src/main/steamLocal');
const { createStore } = require('../src/main/store');
const { createHandlers } = require('../src/main/handlers');
const { parseList, serializeList } = require('../src/main/share');

const json = (body) => ({ ok: true, status: 200, json: async () => body });
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mut-steam-'));

const T = 1281930;
const item = (id, title, updated, extra = {}) => ({
  publishedfileid: id, result: 1, title, time_updated: updated, subscriptions: 100, favorited: 7,
  consumer_app_id: T, creator_app_id: T, preview_url: 'https://images.example/p.png', tags: [{ tag: '1.4.4' }, { tag: 'Utilities' }], ...extra,
});
const ITEMS = {
  1000001: item('1000001', 'Calamity', 1000000),
  1000002: item('1000002', 'Hero', 2000000),
  2000000: item('2000000', 'My collection', 500000, { tags: [], consumer_app_id: 766 }),
  3000000: item('3000000', 'Zomboid mod', 1000000, { consumer_app_id: 108600, creator_app_id: 108600, tags: [{ tag: 'Build 42' }] }),
};
const CHILDREN = { 2000000: ['1000001', '1000002'] };

function fakeSteam(log = []) {
  return async (url, init = {}) => {
    log.push({ url, init });
    const form = new URLSearchParams(init.body);
    if (url.includes('GetPublishedFileDetails')) {
      const ids = [...form].filter(([k]) => k.startsWith('publishedfileids')).map(([, v]) => v);
      return json({ response: { publishedfiledetails: ids.map((id) => ITEMS[id] || { publishedfileid: id, result: 9 }) } });
    }
    if (url.includes('GetCollectionDetails')) {
      const id = form.get('publishedfileids[0]');
      const children = (CHILDREN[id] || []).map((c) => ({ publishedfileid: c, filetype: 0 }));
      return json({ response: { collectiondetails: [children.length ? { publishedfileid: id, result: 1, children } : { publishedfileid: id, result: 9 }] } });
    }
    if (url.includes('QueryFiles')) return json({ response: { publishedfiledetails: [ITEMS[1000001]] } });
    return json({});
  };
}

test('parseWorkshopId reads links and bare ids, nothing else', () => {
  assert.equal(steam.parseWorkshopId('https://steamcommunity.com/sharedfiles/filedetails/?id=2824688072&searchtext=x'), '2824688072');
  assert.equal(steam.parseWorkshopId('steamcommunity.com/workshop/filedetails/?id=2824688072'), '2824688072');
  assert.equal(steam.parseWorkshopId(' 2824688072 '), '2824688072');
  assert.equal(steam.parseWorkshopId('Calamity 1.4'), null);
  assert.equal(steam.parseWorkshopId('https://evil.example/?id=2824688072'), null);
});

test('getInfo maps a mod: date, version tags, subscribers, page link', async () => {
  const info = await steam.getInfo('1000001', 'mod', fakeSteam());
  assert.equal(info.latest.publishedAt, new Date(1000000 * 1000).toISOString());
  assert.deepEqual(info.latest.gameVersions, ['1.4.4']);
  assert.deepEqual(info.compat, ['1.4.4|*']);
  assert.deepEqual(info.stats, { downloads: 100, followers: 7 });
  assert.equal(info.url, 'https://steamcommunity.com/sharedfiles/filedetails/?id=1000001');
  await assert.rejects(steam.getInfo('42', 'mod', fakeSteam()), { code: 'NOT_FOUND' });
});

test('a collection is dated by the newest of itself and its mods', async () => {
  const info = await steam.getInfo('2000000', 'modpack', fakeSteam());
  assert.equal(info.latest.publishedAt, new Date(2000000 * 1000).toISOString());
});

test('getDetails asks for at most 100 ids per request', async () => {
  const log = [];
  await steam.getDetails(Array.from({ length: 150 }, (_, i) => String(5000000 + i)), fakeSteam(log));
  assert.equal(log.length, 2);
  assert.equal(new URLSearchParams(log[0].init.body).get('itemcount'), '100');
});

test('lookup: a mod, a collection, and an item of the other game', async () => {
  assert.equal((await steam.lookup('1000001', 'terraria', fakeSteam())).kind, 'mod');
  assert.equal((await steam.lookup('2000000', 'terraria', fakeSteam())).kind, 'modpack');
  await assert.rejects(steam.lookup('3000000', 'terraria', fakeSteam()), { code: 'WRONG_GAME' });
});

test('search needs a key and sends the app id and kind', async () => {
  await assert.rejects(steam.search('x', 'mod', 'terraria', '', fakeSteam()), { code: 'NO_STEAM_KEY' });
  const log = [];
  const hits = await steam.search('calamity', 'modpack', 'terraria', 'K', fakeSteam(log), 'relevance', 40, 20);
  const url = new URL(log[0].url);
  assert.equal(url.searchParams.get('appid'), String(T));
  assert.equal(url.searchParams.get('search_text'), 'calamity');
  assert.equal(url.searchParams.get('filetype'), '1');
  assert.equal(url.searchParams.get('page'), '3');
  assert.equal(hits[0].source, 'steam');
  assert.equal(hits[0].kind, 'modpack');
});

test('workshopIds reads numbered folders from every Steam library', () => {
  const a = tmp();
  const b = tmp();
  fs.mkdirSync(path.join(a, 'steamapps', 'workshop', 'content', String(T), '1000001'), { recursive: true });
  fs.mkdirSync(path.join(b, 'steamapps', 'workshop', 'content', String(T), '1000002'), { recursive: true });
  fs.mkdirSync(path.join(a, 'steamapps', 'workshop', 'content', String(T), 'notanid'));
  fs.writeFileSync(path.join(a, 'steamapps', 'libraryfolders.vdf'), `"libraryfolders"\n{\n "0" { "path" "${b.replace(/\\/g, '\\\\')}" }\n}`);
  const libs = libraryFolders(a);
  assert.equal(libs.length, 2);
  assert.deepEqual(workshopIds(T, libs).sort(), ['1000001', '1000002']);
  assert.deepEqual(workshopIds(108600, libs), []);
});

function app() {
  const store = createStore(path.join(tmp(), 'd.json'));
  const handlers = createHandlers({ store, fetchFn: fakeSteam(), now: () => new Date('2026-12-10T00:00:00Z') });
  return { handlers, store };
}

test('each game has its own lists and switching games switches list', async () => {
  const { handlers } = app();
  let data = await handlers.getState();
  assert.deepEqual(data.lists.map((l) => [l.id, l.game]), [['main', 'minecraft'], ['terraria', 'terraria'], ['zomboid', 'zomboid']]);
  data = await handlers.setGame('terraria');
  assert.equal(data.activeList, 'terraria');
  data = await handlers.createList('Server');
  assert.equal(data.lists.at(-1).game, 'terraria');
  await handlers.setGame('minecraft');
  data = await handlers.setGame('terraria');
  assert.equal(data.activeList, 'list-1'); // the last one used for this game
  data = await handlers.deleteList('list-1');
  assert.equal(data.activeList, 'terraria');
  assert.equal((await handlers.deleteList('terraria')).lists.length, 3);
  assert.equal((await handlers.setGame('chess')).activeList, 'terraria');
});

test('pasting a link adds the mod to the game list; results stay in their game', async () => {
  const { handlers } = app();
  await handlers.setGame('terraria');
  const found = await handlers.search('https://steamcommunity.com/sharedfiles/filedetails/?id=1000001', 'mod', 'steam', 'relevance', 0);
  assert.equal(found.results[0].name, 'Calamity');
  const data = await handlers.addEntry(found.results[0]);
  assert.equal(data.entries[0].id, 'steam:1000001');
  assert.deepEqual(data.entries[0].lists, ['terraria']);
  assert.equal(data.entries[0].stats.downloads, 100);
  // A Minecraft project cannot land in a Steam list, nor the other way round.
  assert.equal((await handlers.addEntry({ source: 'modrinth', projectId: 'a', name: 'a' })).entries.length, 1);
  await handlers.setGame('minecraft');
  assert.equal((await handlers.addEntry(found.results[0])).entries[0].lists.length, 1);
  assert.deepEqual(await handlers.search('x', 'mod', 'steam', 'relevance', 0), { error: 'UNKNOWN' });
});

test('importing downloaded mods adds those of the active game', async () => {
  const { handlers } = app();
  await handlers.setGame('terraria');
  const res = await handlers.importWorkshop(['1000001', '3000000', '42']);
  assert.equal(res.total, 3);
  assert.equal(res.found, 1);
  assert.deepEqual(res.data.entries.map((e) => e.name), ['Calamity']);
});

test('collection contents list its mods with dates', async () => {
  const { handlers } = app();
  await handlers.setGame('terraria');
  await handlers.addEntry({ source: 'steam', projectId: '2000000', name: 'My collection', kind: 'modpack' });
  const res = await handlers.getContents('steam:2000000');
  assert.deepEqual(res.items.map((i) => i.name), ['Hero', 'Calamity']);
  assert.equal(res.items[0].source, 'steam');
});

test('a shared list only imports into the same game', async () => {
  const text = serializeList('x', [{ source: 'steam', projectId: '1000001', name: 'Calamity', kind: 'mod' }], 'terraria');
  assert.equal(parseList(text).game, 'terraria');
  const { handlers } = app();
  assert.deepEqual(await handlers.importList(text), { error: 'WRONG_GAME' });
  await handlers.setGame('terraria');
  assert.equal((await handlers.importList(text)).count, 1);
});

test('the Steam key is stored encrypted like the CurseForge key', () => {
  const file = path.join(tmp(), 'd.json');
  const codec = { encrypt: (s) => Buffer.from(s).toString('base64'), decrypt: (b) => Buffer.from(b, 'base64').toString() };
  const store = createStore(file, codec);
  const data = store.load();
  data.settings.steamApiKey = 'STEAMSECRET';
  store.save(data);
  assert.ok(!fs.readFileSync(file, 'utf8').includes('STEAMSECRET'));
  assert.equal(store.load().settings.steamApiKey, 'STEAMSECRET');
});
