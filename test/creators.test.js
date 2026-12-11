'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const creators = require('../src/main/creators');
const { createStore } = require('../src/main/store');
const { createHandlers } = require('../src/main/handlers');

const json = (body) => ({ ok: true, status: 200, json: async () => body });
const missing = () => ({ ok: false, status: 404, json: async () => ({}) });

const project = (projectId, updatedAt, createdAt = '2025-01-01T00:00:00.000Z') => ({ projectId, name: projectId, updatedAt, createdAt });

test('diffProjects: nothing is flagged on the first look', () => {
  const out = creators.diffProjects([], [project('a', '2026-01-01T00:00:00.000Z')], null);
  assert.equal(out[0].flag, null);
});

test('diffProjects: new, updated, unchanged and resurfaced projects', () => {
  const since = '2026-06-01T00:00:00.000Z';
  const prev = [
    { ...project('same', '2026-01-01T00:00:00.000Z'), flag: null },
    { ...project('changed', '2026-01-01T00:00:00.000Z'), flag: null },
    { ...project('fresh', '2026-05-01T00:00:00.000Z'), flag: 'new' },
  ];
  const out = creators.diffProjects(prev, [
    project('same', '2026-01-01T00:00:00.000Z'),
    project('changed', '2026-07-01T00:00:00.000Z'),
    project('fresh', '2026-07-01T00:00:00.000Z'),
    project('born', '2026-07-01T00:00:00.000Z', '2026-07-01T00:00:00.000Z'),
    project('unseen-old', '2026-02-01T00:00:00.000Z'), // slid into the newest 50
    project('unseen-changed', '2026-07-02T00:00:00.000Z'),
  ], since);
  assert.deepEqual(out.map((p) => [p.projectId, p.flag]), [
    ['same', null], ['changed', 'updated'], ['fresh', 'new'], ['born', 'new'], ['unseen-old', null], ['unseen-changed', 'updated'],
  ]);
});

// A fake Modrinth with one user whose projects the test can change.
function fakeModrinth(state) {
  return async (url) => {
    if (url.endsWith('/project/P/members')) return json([{ user: { id: 'U1', username: 'alice', avatar_url: 'https://cdn.example/a.png' } }]);
    if (url.endsWith('/v2/user/alice') || url.endsWith('/v2/user/U1')) return json({ id: 'U1', username: 'alice' });
    if (url.endsWith('/user/U1/projects')) {
      if (state.fail) return { ok: false, status: 500, json: async () => ({}) };
      return json(state.projects.map(([id, version]) => ({
        id, slug: id.toLowerCase(), title: `Mod ${id}`, project_type: 'mod', downloads: 5, published: '2025-01-01T00:00:00Z', updated: '2020-01-01T00:00:00Z', versions: [version],
      })));
    }
    if (url.includes('/versions?ids=')) {
      const ids = JSON.parse(decodeURIComponent(url.split('ids=')[1]));
      return json(ids.map((id) => ({ id, date_published: state.dates[id] })));
    }
    return missing();
  };
}

function app(state, settings) {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mut-cr-')), 'd.json');
  const store = createStore(file);
  if (settings) {
    const data = store.load();
    Object.assign(data.settings, settings);
    store.save(data);
  }
  let clock = Date.parse('2026-06-01T00:00:00Z');
  const handlers = createHandlers({ store, fetchFn: state.fetch || fakeModrinth(state), now: () => new Date(clock) });
  return { handlers, store, later: () => { clock += 86400000; } };
}

test('find a creator from a project or by exact username, then follow', async () => {
  const state = { projects: [['A', 'v1']], dates: { v1: '2026-01-01T00:00:00Z' } };
  const { handlers } = app(state);
  const found = await handlers.findCreators('modrinth', 'P');
  assert.deepEqual(found.items.map((c) => [c.creatorId, c.name, c.followed]), [['U1', 'alice', false]]);
  assert.equal((await handlers.searchCreators('alice', 'modrinth')).items[0].creatorId, 'U1');
  assert.deepEqual((await handlers.searchCreators('nobody', 'modrinth')).items, []);

  const res = await handlers.followCreator(found.items[0]);
  const [creator] = res.data.creators;
  assert.equal(creator.game, 'minecraft');
  assert.equal(creator.projects[0].updatedAt, '2026-01-01T00:00:00Z'); // the release date, not "updated"
  assert.equal(creator.projects[0].flag, null);
  assert.equal((await handlers.findCreators('modrinth', 'P')).items[0].followed, true);
  assert.equal((await handlers.followCreator(found.items[0])).data.creators.length, 1);
});

test('refresh flags new and updated projects, mark seen and unfollow clear them', async () => {
  const state = { projects: [['A', 'v1']], dates: { v1: '2026-01-01T00:00:00Z', v2: '2026-06-01T12:00:00Z', v3: '2026-06-01T12:00:00Z' } };
  const { handlers, later } = app(state);
  await handlers.followCreator({ source: 'modrinth', creatorId: 'U1', name: 'alice' });
  later();
  state.projects = [['A', 'v2'], ['B', 'v3']];
  let data = await handlers.refreshAll();
  assert.deepEqual(data.creators[0].projects.map((p) => p.flag), ['updated', 'updated']);
  data = await handlers.markSeen('all');
  assert.deepEqual(data.creators[0].projects.map((p) => p.flag), [null, null]);

  state.fail = true;
  data = await handlers.refreshAll();
  assert.equal(data.creators[0].error, 'UNKNOWN');
  assert.equal(data.creators[0].projects.length, 2); // what was known stays

  assert.deepEqual((await handlers.unfollowCreator('minecraft:modrinth:U1')).creators, []);
});

test('creators stay inside their game and bad input is refused', async () => {
  const { handlers } = app({ projects: [], dates: {} });
  assert.equal((await handlers.followCreator({ source: 'steam', creatorId: '76561190000000000', name: 'x' })).error, 'UNKNOWN');
  assert.equal((await handlers.followCreator({ source: 'modrinth', creatorId: '../x', name: 'x' })).error, 'UNKNOWN');
  await handlers.setGame('terraria');
  assert.equal((await handlers.followCreator({ source: 'steam', creatorId: '76561190000000000', name: 'x' })).error, 'NO_STEAM_KEY');
  assert.equal((await handlers.searchCreators('someone', 'steam')).error, 'NO_STEAM_KEY');
});

test('CurseForge: authors by part of a name and their mods and modpacks only', async () => {
  const mod = (id, classId) => ({
    id, classId, name: `M${id}`, dateReleased: '2026-02-01T00:00:00Z', dateCreated: '2025-01-01T00:00:00Z', downloadCount: 3,
    logo: null, links: { websiteUrl: 'https://www.curseforge.com/x' }, authors: [{ id: 7, name: 'Bobby' }, { id: 8, name: 'other' }],
  });
  const urls = [];
  const fetch = async (url) => { urls.push(url); return json({ data: [mod(1, 6), mod(2, 4471), mod(3, 12)] }); };
  const { handlers } = app({ fetch }, { curseforgeApiKey: 'K' });
  const found = await handlers.searchCreators('bob', 'curseforge');
  assert.deepEqual(found.items.map((c) => [c.creatorId, c.name]), [['7', 'Bobby']]);
  const res = await handlers.followCreator(found.items[0]);
  assert.deepEqual(res.data.creators[0].projects.map((p) => p.kind), ['mod', 'modpack']);
  assert.equal(new URL(urls.at(-1)).searchParams.get('authorId'), '7');
});

test('Steam: profile link or custom name, mods and collections', async () => {
  const urls = [];
  const fetch = async (url) => {
    urls.push(url);
    const u = new URL(url);
    if (url.includes('ResolveVanityURL')) return json({ response: u.searchParams.get('vanityurl') === 'carol' ? { success: 1, steamid: '76561190000000001' } : { success: 42 } });
    if (url.includes('GetPlayerSummaries')) return json({ response: { players: [{ steamid: '76561190000000001', personaname: 'Carol' }] } });
    if (url.includes('GetUserFiles')) {
      const collection = u.searchParams.get('filetype') === '1';
      return json({ response: { publishedfiledetails: [{ publishedfileid: collection ? '2000000' : '1000000', result: 1, title: collection ? 'Pack' : 'Item', time_updated: collection ? 100 : 200, time_created: 50 }] } });
    }
    return missing();
  };
  const { handlers } = app({ fetch }, { steamApiKey: 'S' });
  await handlers.setGame('zomboid');
  for (const query of ['carol', 'https://steamcommunity.com/id/carol/', 'https://steamcommunity.com/profiles/76561190000000001']) {
    assert.equal((await handlers.searchCreators(query, 'steam')).items[0].name, 'Carol', query);
  }
  assert.deepEqual((await handlers.searchCreators('nobody', 'steam')).items, []);
  const res = await handlers.followCreator({ source: 'steam', creatorId: '76561190000000001', name: 'Carol' });
  assert.deepEqual(res.data.creators[0].projects.map((p) => [p.name, p.kind]), [['Item', 'mod'], ['Pack', 'modpack']]);
  const listed = new URL(urls.find((u) => u.includes('GetUserFiles')));
  assert.equal(listed.searchParams.get('appid'), '108600');
});
