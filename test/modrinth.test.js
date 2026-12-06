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
  assert.ok(url.includes('limit=10'));
  assert.equal(init.headers['User-Agent'], `ModUpdateTracker/${pkg.version} (desktop app)`);
  assert.deepEqual(res, [
    { source: 'modrinth', projectId: 'P1', name: 'Create', kind: 'mod', summary: 'Gears', iconUrl: 'http://i/x.png' },
    { source: 'modrinth', projectId: 'P2', name: 'Other', kind: 'mod', summary: 'd', iconUrl: null },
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
