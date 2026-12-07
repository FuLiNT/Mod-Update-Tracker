'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { search, getLatest } = require('../src/main/sources/modrinth');
const pkg = require('../package.json');

function fakeFetch(body, { ok = true, status = 200 } = {}) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, init });
    return { ok, status, json: async () => body };
  };
  fn.calls = calls;
  return fn;
}

test('search builds URL with facets and User-Agent, maps hits', async () => {
  const f = fakeFetch({
    hits: [{ project_id: 'P1', title: 'Create', description: 'Gears', icon_url: 'http://i/x.png' },
      { project_id: 'P2', title: 'Other', description: 'd', icon_url: null }],
  });
  const res = await search('create', 'mod', f);
  assert.equal(f.calls.length, 1);
  const { url, init } = f.calls[0];
  assert.match(url, /^https:\/\/api\.modrinth\.com\/v2\/search\?/);
  assert.ok(url.includes('query=create'));
  assert.ok(url.includes('facets='));
  assert.ok(url.includes('project_type%3Amod'));
  assert.ok(url.includes('limit=20'));
  assert.equal(init.headers['User-Agent'], `ModUpdateTracker/${pkg.version} (desktop app)`);
  assert.deepEqual(res, [
    { source: 'modrinth', projectId: 'P1', name: 'Create', kind: 'mod', summary: 'Gears', iconUrl: 'http://i/x.png', downloads: null },
    { source: 'modrinth', projectId: 'P2', name: 'Other', kind: 'mod', summary: 'd', iconUrl: null, downloads: null },
  ]);
});

test('search modpack facet', async () => {
  const f = fakeFetch({ hits: [] });
  await search('x', 'modpack', f);
  assert.ok(f.calls[0].url.includes('project_type%3Amodpack'));
});

test('search encodes query text', async () => {
  const f = fakeFetch({ hits: [] });
  await search('a b&c#é', 'mod', f);
  assert.ok(f.calls[0].url.includes(`query=${encodeURIComponent('a b&c#é')}`));
});

test('search with empty or blank query returns [] without request', async () => {
  const f = fakeFetch({ hits: [] });
  assert.deepEqual(await search('', 'mod', f), []);
  assert.deepEqual(await search('   ', 'mod', f), []);
  assert.equal(f.calls.length, 0);
});

const versions = [
  { version_number: '1.0', name: 'old', date_published: '2023-01-01T00:00:00Z', version_type: 'release', game_versions: ['1.19'] },
  { version_number: '3.0', name: 'new', date_published: '2024-06-01T12:00:00.000Z', version_type: 'beta', game_versions: ['1.20.1', '1.20.2'] },
  { version_number: '2.0', name: 'mid', date_published: '2023-12-01T00:00:00Z', version_type: 'alpha', game_versions: ['1.20'] },
];

test('getLatest picks greatest date_published regardless of order', async () => {
  const f = fakeFetch(versions);
  const r = await getLatest('abc/def', f);
  assert.deepEqual(r, {
    id: null,
    loaders: [],
    requires: [],
    versionName: '3.0',
    publishedAt: '2024-06-01T12:00:00.000Z',
    gameVersions: ['1.20.1', '1.20.2'],
    channel: 'beta',
  });
  assert.ok(f.calls[0].url.endsWith('/v2/project/abc%2Fdef/version'));
  assert.equal(f.calls[0].init.headers['User-Agent'], `ModUpdateTracker/${pkg.version} (desktop app)`);
});

test('getLatest falls back to name, maps unknown type to release, skips bad dates', async () => {
  const f = fakeFetch([
    { name: 'Bad', date_published: 'nope', version_type: 'release', game_versions: [] },
    { name: 'Named', date_published: '2024-01-01T00:00:00Z', version_type: 'weird', game_versions: ['1.20'] },
  ]);
  const r = await getLatest('p', f);
  assert.equal(r.versionName, 'Named');
  assert.equal(r.channel, 'release');
});

test('getLatest returns null for empty list', async () => {
  assert.equal(await getLatest('p', fakeFetch([])), null);
});

test('HTTP errors map to codes', async () => {
  await assert.rejects(getLatest('p', fakeFetch({}, { ok: false, status: 404 })), { code: 'NOT_FOUND' });
  await assert.rejects(getLatest('p', fakeFetch({}, { ok: false, status: 429 })), { code: 'RATE_LIMITED' });
  await assert.rejects(getLatest('p', fakeFetch({}, { ok: false, status: 500 })), { code: 'UNKNOWN' });
  await assert.rejects(search('q', 'mod', fakeFetch({}, { ok: false, status: 404 })), { code: 'NOT_FOUND' });
});

test('fetch rejection maps to NETWORK', async () => {
  const f = async () => { throw new TypeError('fetch failed'); };
  await assert.rejects(getLatest('p', f), { code: 'NETWORK' });
  await assert.rejects(search('q', 'mod', f), { code: 'NETWORK' });
});

test('JSON parse failure maps to UNKNOWN', async () => {
  const f = async () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError('bad'); } });
  await assert.rejects(getLatest('p', f), { code: 'UNKNOWN' });
});

test('getJson: TimeoutError while reading body maps to NETWORK, SyntaxError to UNKNOWN', async () => {
  const mk = (err) => async () => ({ ok: true, status: 200, json: async () => { throw err; } });
  const timeout = new Error('timed out');
  timeout.name = 'TimeoutError';
  await assert.rejects(getLatest('P', mk(timeout)), { code: 'NETWORK' });
  await assert.rejects(getLatest('P', mk(new SyntaxError('bad'))), { code: 'UNKNOWN' });
});

const { getInfo } = require('../src/main/sources/modrinth');

function routedFetch(routes) {
  const calls = [];
  const fn = async (url) => {
    calls.push(url);
    const key = Object.keys(routes).find((k) => url.endsWith(k));
    const r = routes[key];
    if (r instanceof Error) throw r;
    return { ok: true, status: 200, json: async () => r };
  };
  fn.calls = calls;
  return fn;
}

const infoVersions = [
  { version_number: '1.0', date_published: '2026-01-01T00:00:00Z', version_type: 'release', game_versions: ['1.20.1'] },
  { version_number: '2.0', date_published: '2026-03-01T00:00:00Z', version_type: 'beta', game_versions: ['1.21'] },
  { version_number: 'x', date_published: 'garbage', game_versions: [] },
];

test('getInfo returns history newest first, stats and page link', async () => {
  const f = routedFetch({ '/project/p%2Fq/version': infoVersions, '/project/p%2Fq': { downloads: 10, followers: 3 } });
  const info = await getInfo('p/q', f);
  assert.deepEqual(info.history.map((r) => r.versionName), ['2.0', '1.0']);
  assert.equal(info.latest.versionName, '2.0');
  assert.equal(info.latest.channel, 'beta');
  assert.deepEqual(info.stats, { downloads: 10, followers: 3 });
  assert.equal(info.url, 'https://modrinth.com/project/p%2Fq');
  assert.equal(f.calls.length, 2);
});

test('getInfo caps history at 50 releases', async () => {
  const many = Array.from({ length: 60 }, (_, i) => ({
    version_number: String(i), date_published: new Date(Date.UTC(2026, 0, 1 + i)).toISOString(), game_versions: [],
  }));
  const info = await getInfo('p', routedFetch({ '/version': many, '/project/p': {} }));
  assert.equal(info.history.length, 50);
  assert.equal(info.history[0].versionName, '59');
});

test('getInfo keeps the releases when only the stats request fails', async () => {
  const f = routedFetch({ '/project/p/version': infoVersions, '/project/p': new Error('down') });
  const info = await getInfo('p', f);
  assert.equal(info.stats, null);
  assert.equal(info.latest.versionName, '2.0');
});

test('getInfo rejects when the version request fails', async () => {
  const f = routedFetch({ '/project/p/version': new Error('down'), '/project/p': {} });
  await assert.rejects(getInfo('p', f), { code: 'NETWORK' });
});

test('getInfo with no releases gives null latest and empty history', async () => {
  const info = await getInfo('p', routedFetch({ '/project/p/version': [], '/project/p': { downloads: 1, followers: 1 } }));
  assert.equal(info.latest, null);
  assert.deepEqual(info.history, []);
});

test('search: sort maps to Modrinth index, and an empty query browses only when sorted', async () => {
  const f = fakeFetch({ hits: [{ project_id: 'P', title: 'Big', description: '', downloads: 1500 }] });
  assert.deepEqual(await search('   ', 'modpack', f), []);
  assert.equal(f.calls.length, 0);
  const res = await search('', 'modpack', f, 'downloads');
  assert.ok(f.calls[0].url.includes('index=downloads'));
  assert.ok(f.calls[0].url.includes('query=&'));
  assert.equal(res[0].downloads, 1500);
  await search('x', 'mod', f, 'popular');
  assert.ok(f.calls[1].url.includes('index=follows'));
  await search('x', 'mod', f, 'bogus');
  assert.ok(f.calls[2].url.includes('index=relevance'));
});

test('search: offset is sent for paging', async () => {
  const f = fakeFetch({ hits: [] });
  await search('x', 'mod', f);
  await search('x', 'mod', f, 'relevance', 40);
  assert.ok(f.calls[0].url.includes('offset=0'));
  assert.ok(f.calls[1].url.includes('offset=40'));
});
