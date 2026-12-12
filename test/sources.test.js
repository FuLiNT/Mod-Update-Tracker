'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const extra = require('../src/main/sources/extra');
const { makeGame, sourcesOf, GAMES } = require('../src/shared/games');
const { createStore } = require('../src/main/store');
const { createHandlers } = require('../src/main/handlers');

const json = (body) => ({ ok: true, status: 200, json: async () => body });
const missing = { ok: false, status: 404, json: async () => ({}) };
const from = (routes, log = []) => async (url, init) => {
  log.push({ url, init });
  const found = Object.keys(routes).find((part) => url.includes(part));
  return found ? json(typeof routes[found] === 'function' ? routes[found](url, init) : routes[found]) : missing;
};

test('the new games are made from their own kinds of reference', () => {
  assert.equal(makeGame('factorio', 'factorio', 'Factorio').id, 'fa-factorio');
  assert.equal(makeGame('factorio', 'other', 'x'), null);
  assert.equal(makeGame('nexus', 'stardewvalley', 'Stardew Valley').nexusDomain, 'stardewvalley');
  assert.equal(makeGame('nexus', '../x', 'x'), null);
  assert.equal(makeGame('modio', 6715, "Baldur's Gate 3").modioId, 6715);
  assert.deepEqual(sourcesOf(GAMES[1]), ['steam', 'github']);
});

test('Hangar versions carry Paper game versions', async () => {
  const fetchFn = from({
    '/versions': { result: [{ name: '2.0', createdAt: '2026-02-01T00:00:00Z', channel: { name: 'Snapshot' }, platformDependencies: { PAPER: ['1.21'] } }] },
    '/projects/Via': { namespace: { owner: 'Team', slug: 'Via' }, stats: { downloads: 5, stars: 2 } },
  });
  const info = await extra.hangar.getInfo('Via', {}, fetchFn);
  assert.deepEqual(info.latest.gameVersions, ['1.21']);
  assert.equal(info.latest.channel, 'beta');
  assert.equal(info.url, 'https://hangar.papermc.io/Team/Via');
  await assert.rejects(extra.hangar.getInfo('..', {}, fetchFn), { code: 'NOT_FOUND' });
});

test('Spiget search treats "no match" as empty and picks the post nearest a version', async () => {
  assert.deepEqual(await extra.spiget.search('zzz', 'mod', {}, {}, from({}), 'relevance', 0, 20), []);
  const fetchFn = from({
    '/versions/7': { releaseDate: 1000000 },
    '/updates': [{ date: 1000050, title: 'near', description: Buffer.from('<p>fix</p>').toString('base64') }, { date: 2000000, title: 'far' }],
  });
  assert.equal(await extra.spiget.getChangelog('1', '7', {}, fetchFn), 'near\n\n<p>fix</p>');
});

test('GitHub takes a repository link, skips drafts and reports a spent quota', async () => {
  const fetchFn = from({
    '/releases?': [
      { id: 2, tag_name: 'v2', published_at: '2026-03-01T00:00:00Z', prerelease: true, assets: [{ download_count: 4 }] },
      { id: 3, tag_name: 'v3', draft: true },
      { id: 1, tag_name: 'v1', published_at: '2026-01-01T00:00:00Z', assets: [] },
    ],
    'repos/a/b': { full_name: 'a/b', name: 'b', owner: { avatar_url: 'https://i/a.png' } },
  });
  const [hit] = await extra.github.search('https://github.com/a/b.git', 'mod', {}, {}, fetchFn, 'relevance', 0, 20);
  assert.equal(hit.projectId, 'a/b');
  const info = await extra.github.getInfo('a/b', {}, fetchFn);
  assert.deepEqual(info.history.map((r) => r.versionName), ['v2', 'v1']);
  assert.equal(info.latest.channel, 'beta');
  assert.equal(info.stats.downloads, 4);
  await assert.rejects(extra.github.getInfo('a/..', {}, fetchFn), { code: 'NOT_FOUND' });
  const spent = async () => ({ ok: false, status: 403, json: async () => ({}) });
  await assert.rejects(extra.github.getInfo('a/b', {}, spent), { code: 'RATE_LIMITED' });
});

test('Factorio searches its whole list and cuts one version out of the changelog', async () => {
  const log = [];
  const mod = (name, downloads) => ({ name, title: name, owner: 'me', downloads_count: downloads, latest_release: { released_at: '2026-01-01T00:00:00Z' } });
  const line = '-'.repeat(99);
  const fetchFn = from({
    'page_size=max': { results: [mod('big-rails', 900), mod('rails', 1)] },
    '/rails/full': {
      name: 'rails',
      owner: 'me',
      changelog: `${line}\nVersion: 2\n  new\n${line}\nVersion: 1\n  old\n`,
      releases: [{ version: '2', released_at: '2026-02-01T00:00:00Z', info_json: { factorio_version: '2.0', dependencies: ['base >= 2.0', '? opt', 'flib >= 1', '! bad'] } }],
    },
  }, log);
  const hits = await extra.factorio.search('rails', 'mod', {}, {}, fetchFn, 'relevance', 0, 20);
  assert.deepEqual(hits.map((h) => h.projectId), ['rails', 'big-rails']);
  await extra.factorio.search('big', 'mod', {}, {}, fetchFn, 'relevance', 0, 20);
  assert.equal(log.length, 1);
  const info = await extra.factorio.getInfo('rails', {}, fetchFn);
  assert.deepEqual(info.latest.requires, ['flib']);
  assert.equal(await extra.factorio.getChangelog('rails', '1', {}, fetchFn), 'Version: 1\n  old');
});

test('Vintage Story releases are dated and pre-releases marked', async () => {
  const fetchFn = from({
    '/mod/5': { mod: { assetid: 9, releases: [{ releaseid: 1, modversion: '1.0.0-rc.1', created: '2026-05-01 10:00:00', tags: ['1.20'] }] } },
  });
  const info = await extra.vintagestory.getInfo('5', {}, fetchFn);
  assert.equal(info.latest.publishedAt, '2026-05-01T10:00:00Z');
  assert.equal(info.latest.channel, 'beta');
});

test('Nexus keeps main files only, one per version', async () => {
  const file = (fileId, version, date, category) => ({ fileId, version, date, category, changelogText: ['a', 'b'] });
  const fetchFn = async (url, init) => {
    const { query } = JSON.parse(init.body);
    if (query.includes('game(domainName')) return json({ data: { game: { id: 1 } } });
    return json({ data: {
      mod: { modId: 2, name: 'M', downloads: 3, endorsements: 1, game: { domainName: 'g' } },
      modFiles: [file(1, '1.0', 100, 'OLD_VERSION'), file(2, '2.0', 200, 'MAIN'), file(3, '2.0', 201, 'MAIN'), file(4, '9', 300, 'OPTIONAL')],
    } });
  };
  const info = await extra.nexus.getInfo('g/2', {}, fetchFn);
  assert.deepEqual(info.history.map((r) => r.id), ['3', '1']);
  assert.equal(info.url, 'https://www.nexusmods.com/g/mods/2');
  assert.equal(await extra.nexus.getChangelog('g/2', '3', {}, fetchFn), 'a\nb');
});

test('mod.io needs a key and only calls its own addresses', async () => {
  const log = [];
  const fetchFn = from({ '/games/5/mods': { data: [{ id: 1, game_id: 5, name: 'X' }] } }, log);
  await assert.rejects(extra.modio.search('x', 'mod', { modioId: 5 }, {}, fetchFn, 'relevance', 0, 20), { code: 'NO_MODIO_KEY' });
  await extra.modio.search('x', 'mod', { modioId: 5 }, { modioApiKey: 'k', modioApiPath: 'https://evil.example/v1' }, fetchFn, 'relevance', 0, 20);
  assert.ok(log[0].url.startsWith('https://api.mod.io/v1/'));
  await extra.modio.search('x', 'mod', { modioId: 5 }, { modioApiKey: 'k', modioApiPath: 'https://u-12.modapi.io/v1' }, fetchFn, 'relevance', 0, 20);
  assert.ok(log[1].url.startsWith('https://u-12.modapi.io/v1/'));
});

test('a GitHub mod can be tracked in any game and its owner followed', async () => {
  const fetchFn = from({
    '/releases?': [{ id: 1, tag_name: 'v1', published_at: '2026-01-01T00:00:00Z', assets: [] }],
    'users/a/repos': [{ full_name: 'a/b', name: 'b', pushed_at: '2026-01-02T00:00:00Z', created_at: '2025-01-01T00:00:00Z' }],
    'repos/a/b': { full_name: 'a/b', name: 'b' },
  });
  const store = createStore(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mut-src-')), 'd.json'));
  const handlers = createHandlers({ store, fetchFn, now: () => new Date('2026-12-12T00:00:00Z') });
  await handlers.setActiveList('terraria');
  const { results } = await handlers.search('a/b', 'mod', 'github', 'relevance', 0, 20);
  const data = await handlers.addEntry(results[0]);
  assert.equal(data.entries[0].latest.versionName, 'v1');
  const followed = await handlers.followCreator({ source: 'github', creatorId: 'a', name: 'a' });
  assert.equal(followed.data.creators[0].projects.length, 1);
  assert.deepEqual(await handlers.search('x', 'mod', 'nexus', 'relevance', 0, 20), { error: 'UNKNOWN' });
});
