'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const ts = require('../src/main/sources/thunderstore');
const { makeGame } = require('../src/shared/games');
const { createStore } = require('../src/main/store');
const { createHandlers } = require('../src/main/handlers');

const json = (body) => ({ ok: true, status: 200, json: async () => body });
const hit = (name, extra = {}) => ({
  namespace: 'Team', name, description: 'd', icon_url: 'https://i/x.png', download_count: 5,
  categories: [{ slug: 'mods' }], last_updated: '2026-02-01T00:00:00Z', datetime_created: '2025-01-01T00:00:00Z', ...extra,
});

// 45 listed mods, one package with two versions.
function fake(log = []) {
  return async (url) => {
    log.push(url);
    if (url.includes('/filters/')) return json({ package_categories: [{ id: '18', slug: 'modpacks' }] });
    if (url.includes('/listing/')) {
      const page = Number(new URL(url).searchParams.get('page'));
      const all = Array.from({ length: 45 }, (_, i) => hit(`Mod_${i}`));
      return json({ results: all.slice((page - 1) * 20, page * 20), next: page * 20 < 45 ? 'x' : null });
    }
    if (url.includes('/versions/')) return json([
      { version_number: '1.0.0', datetime_created: '2026-01-01T00:00:00Z' },
      { version_number: '1.1.0', datetime_created: '2026-03-01T00:00:00Z' },
    ]);
    if (url.includes('/changelog/')) return json({ markdown: '## 1.1.0' });
    if (url.includes('package-metrics')) return json({ downloads: 900, rating_score: 7 });
    if (url.includes('/experimental/community/')) return json({ results: [{ identifier: 'valheim', name: 'Valheim' }], pagination: { next_link: null } });
    if (url.includes('/experimental/package/')) return json({
      namespace: 'Team', name: 'Mod_1', package_url: 'https://thunderstore.io/package/Team/Mod_1/',
      community_listings: [{ community: 'valheim', categories: ['Mods'] }],
      latest: { description: 'd', icon: 'https://i/x.png', dependencies: ['denikson-BepInExPack_Valheim-5.4.2'] },
    });
    return { ok: false, status: 404, json: async () => ({}) };
  };
}

test('a Thunderstore game is made from a community name, not a number', () => {
  assert.equal(makeGame('thunderstore', 'valheim', 'Valheim').id, 'ts-valheim');
  assert.equal(makeGame('thunderstore', '../x', 'x'), null);
  assert.equal(makeGame('steam', 'valheim', 'x'), null);
});

test('search pages through the listing and leaves modpacks out of mods', async () => {
  const log = [];
  const first = await ts.search('mod', 'mod', 'valheim', fake(log), 'relevance', 0, 30);
  assert.equal(first.length, 30);
  assert.equal(first[0].projectId, 'Team/Mod_0');
  assert.equal(first[0].name, 'Mod 0');
  assert.ok(log.some((u) => u.includes('excluded_categories=18')));
  const rest = await ts.search('mod', 'mod', 'valheim', fake(), 'relevance', 30, 30);
  assert.equal(rest.length, 15);
  assert.equal(rest[0].projectId, 'Team/Mod_30');
});

test('a pasted link gives that package; another game is refused', async () => {
  const link = 'https://thunderstore.io/c/valheim/p/Team/Mod_1/';
  assert.deepEqual((await ts.search(link, 'mod', 'valheim', fake())).map((r) => r.projectId), ['Team/Mod_1']);
  await assert.rejects(ts.search(link, 'mod', 'risk', fake()), { code: 'WRONG_GAME' });
});

test('getInfo lists versions newest first with the dependencies of the newest', async () => {
  const info = await ts.getInfo('Team/Mod_1', fake());
  assert.equal(info.latest.versionName, '1.1.0');
  assert.deepEqual(info.latest.requires, ['denikson/BepInExPack_Valheim']);
  assert.deepEqual(info.stats, { downloads: 900, likes: 7 });
  await assert.rejects(ts.getInfo('Team/../x', fake()), { code: 'NOT_FOUND' });
});

test('a Thunderstore game can be added, searched, tracked and its team followed', async () => {
  const store = createStore(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mut-ts-')), 'd.json'));
  const handlers = createHandlers({ store, fetchFn: fake(), now: () => new Date('2026-12-12T00:00:00Z') });
  const found = await handlers.findGames('valh');
  assert.ok(found.games.some((g) => g.source === 'thunderstore' && g.ref === 'valheim'));
  await handlers.addGame({ source: 'thunderstore', ref: 'valheim', name: 'Valheim' });
  const { results } = await handlers.search('mod', 'mod', 'thunderstore', 'relevance', 0, 20);
  const data = await handlers.addEntry(results[0]);
  assert.equal(data.entries[0].latest.versionName, '1.1.0');
  const followed = await handlers.followCreator({ source: 'thunderstore', creatorId: 'Team', name: 'Team' });
  assert.equal(followed.data.creators[0].projects.length, 45);
});
