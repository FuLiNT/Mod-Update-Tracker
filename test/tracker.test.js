'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { refreshAll, sortEntries, entryFromResult } = require('../src/main/tracker');
const sources = require('../src/main/sources');

const NOW = new Date('2026-12-06T12:00:00.000Z');

function ok(body) {
  return { ok: true, status: 200, json: async () => body };
}

// Routes by host. `modrinth` / `curseforge` map projectId -> response body or Error/value to throw.
function routedFetch({ modrinth = {}, curseforge = {}, onCall } = {}) {
  let inFlight = 0;
  let maxInFlight = 0;
  const fn = async (url) => {
    inFlight += 1;
    maxInFlight = Math.max(maxInFlight, inFlight);
    try {
      await new Promise((r) => setTimeout(r, 5));
      if (onCall) onCall(url);
      const u = new URL(url);
      const table = u.hostname === 'api.modrinth.com' ? modrinth : curseforge;
      // /v2/project/{id}/version (Modrinth) and /v1/mods/{id} (CurseForge): id is segment 2.
      const id = decodeURIComponent(u.pathname.split('/').filter(Boolean)[2]);
      const v = table[id];
      if (v instanceof Error) throw v;
      if (v !== undefined && !(typeof v === 'object' && v !== null)) throw v;
      return ok(v === undefined ? [] : v);
    } finally {
      inFlight -= 1;
    }
  };
  Object.defineProperty(fn, 'maxInFlight', { get: () => maxInFlight });
  return fn;
}

const mrVersions = (name, date) => [
  { version_number: name, date_published: date, version_type: 'release', game_versions: ['1.20.1'] },
];
const cfBody = (name, date) => ({
  data: { latestFiles: [{ displayName: name, fileDate: date, gameVersions: ['1.20.1'], releaseType: 1 }] },
});

function entry(source, projectId, extra = {}) {
  return {
    id: `${source}:${projectId}`, source, projectId, name: projectId, kind: 'mod',
    iconUrl: null, latest: null, error: null, checkedAt: null, ...extra,
  };
}

const KEY = { language: 'en', curseforgeApiKey: 'k' };
const NOKEY = { language: 'en', curseforgeApiKey: '' };

test('success sets latest, error null, checkedAt', async () => {
  const f = routedFetch({ modrinth: { a: mrVersions('1.0', '2026-01-01T00:00:00Z') } });
  const input = [entry('modrinth', 'a', { error: 'NETWORK' })];
  const out = await refreshAll(input, KEY, f, NOW);
  assert.equal(out[0].latest.versionName, '1.0');
  assert.equal(out[0].error, null);
  assert.equal(out[0].checkedAt, NOW.toISOString());
  assert.notEqual(out[0], input[0]);
  assert.equal(input[0].latest, null);
  assert.equal(input[0].error, 'NETWORK');
});

test('failing entry does not stop others and keeps previous latest', async () => {
  const prev = { versionName: '0.9', publishedAt: '2025-01-01T00:00:00Z', gameVersions: [], channel: 'release' };
  const f = routedFetch({
    modrinth: { bad: new Error('boom'), good: mrVersions('2.0', '2026-02-01T00:00:00Z') },
  });
  const input = [
    entry('modrinth', 'bad', { latest: prev, checkedAt: 'old' }),
    entry('modrinth', 'good'),
  ];
  const out = await refreshAll(input, KEY, f, NOW);
  assert.equal(out[0].error, 'NETWORK');
  assert.deepEqual(out[0].latest, prev);
  assert.equal(out[0].checkedAt, 'old');
  assert.equal(out[1].error, null);
  assert.equal(out[1].latest.versionName, '2.0');
  assert.equal(out[1].id, 'modrinth:good');
});

test('non-Error throw from getInfo becomes UNKNOWN', async () => {
  // The real clients wrap fetch rejections as NETWORK, so stub getInfo itself.
  const orig = sources.getInfo;
  sources.getInfo = async () => {
    throw 'just a string';
  };
  try {
    const out = await refreshAll([entry('modrinth', 'a')], KEY, async () => ok([]), NOW);
    assert.equal(out[0].error, 'UNKNOWN');
  } finally {
    sources.getInfo = orig;
  }
});

test('fetch rejection (even non-Error) becomes NETWORK', async () => {
  const out = await refreshAll([entry('modrinth', 'a')], KEY, async () => { throw 'offline'; }, NOW);
  assert.equal(out[0].error, 'NETWORK');
});

test('unparsable response body becomes UNKNOWN', async () => {
  const badJson = async () => ({ ok: true, status: 200, json: async () => { throw new Error('bad json'); } });
  const out = await refreshAll([entry('modrinth', 'a')], KEY, badJson, NOW);
  assert.equal(out[0].error, 'UNKNOWN');
});

test('curseforge with empty key gets NO_API_KEY while modrinth succeeds', async () => {
  const f = routedFetch({
    modrinth: { a: mrVersions('1.0', '2026-01-01T00:00:00Z') },
    curseforge: { 7: cfBody('x', '2026-01-01T00:00:00Z') },
  });
  const out = await refreshAll([entry('curseforge', '7'), entry('modrinth', 'a')], NOKEY, f, NOW);
  assert.equal(out[0].error, 'NO_API_KEY');
  assert.equal(out[1].error, null);
  assert.equal(out[1].latest.versionName, '1.0');
});

test('curseforge success with key', async () => {
  const f = routedFetch({ curseforge: { 7: cfBody('CF 1.2', '2026-03-01T00:00:00Z') } });
  const out = await refreshAll([entry('curseforge', '7')], KEY, f, NOW);
  assert.equal(out[0].latest.versionName, 'CF 1.2');
});

test('concurrency never exceeds the limit, order preserved', async () => {
  const table = {};
  const input = [];
  for (let i = 0; i < 10; i += 1) {
    table[`p${i}`] = mrVersions(`v${i}`, '2026-01-01T00:00:00Z');
    input.push(entry('modrinth', `p${i}`));
  }
  const f = routedFetch({ modrinth: table });
  const out = await refreshAll(input, KEY, f, NOW, 3);
  assert.ok(f.maxInFlight <= 3, `max ${f.maxInFlight}`);
  assert.ok(f.maxInFlight > 1);
  assert.deepEqual(out.map((e) => e.latest.versionName), input.map((_, i) => `v${i}`));
  const f2 = routedFetch({ modrinth: table });
  await refreshAll(input, KEY, f2, NOW, 0);
  assert.equal(f2.maxInFlight, 1);
});

test('zero-release project gives latest null and no error', async () => {
  const f = routedFetch({ modrinth: { a: [] } });
  const out = await refreshAll([entry('modrinth', 'a')], KEY, f, NOW);
  assert.equal(out[0].latest, null);
  assert.equal(out[0].error, null);
  assert.equal(out[0].checkedAt, NOW.toISOString());
});

test('empty input returns empty array', async () => {
  assert.deepEqual(await refreshAll([], KEY, async () => { throw new Error('x'); }, NOW), []);
});

const rel = (publishedAt) => ({ versionName: 'v', publishedAt, gameVersions: [], channel: 'release' });

test('sortEntries orders newest first, nulls last, stable, no mutation', () => {
  const a = entry('modrinth', 'a', { latest: rel('2026-01-01T00:00:00Z') });
  const b = entry('modrinth', 'b', { latest: null });
  const c = entry('modrinth', 'c', { latest: rel('2026-03-01T00:00:00Z') });
  const d = entry('modrinth', 'd', { latest: null });
  const e = entry('modrinth', 'e', { latest: rel('2026-01-01T00:00:00Z') });
  const g = entry('modrinth', 'g', { latest: rel('garbage') });
  const input = [a, b, c, d, e, g];
  const out = sortEntries(input);
  assert.deepEqual(out.map((x) => x.projectId), ['c', 'a', 'e', 'b', 'd', 'g']);
  assert.deepEqual(input.map((x) => x.projectId), ['a', 'b', 'c', 'd', 'e', 'g']);
  assert.notEqual(out, input);
  assert.deepEqual(sortEntries(input, 'latest-desc').map((x) => x.projectId), ['c', 'a', 'e', 'b', 'd', 'g']);
});

test('sortEntries compares by time value, not string', () => {
  const x = entry('modrinth', 'x', { latest: rel('2026-01-01T02:00:00+02:00') }); // 00:00Z
  const y = entry('modrinth', 'y', { latest: rel('2026-01-01T00:30:00Z') });
  assert.deepEqual(sortEntries([x, y]).map((e) => e.projectId), ['y', 'x']);
});

test('entryFromResult builds tracked entry', () => {
  const r = { source: 'modrinth', projectId: 'P1', name: 'Create', kind: 'mod', summary: 's', iconUrl: 'u' };
  assert.deepEqual(entryFromResult(r), {
    id: 'modrinth:P1', source: 'modrinth', projectId: 'P1', name: 'Create', kind: 'mod',
    iconUrl: 'u', latest: null, history: [], compat: [], stats: null, url: null, isNew: false,
    status: 'none', note: '', error: null, checkedAt: null,
  });
});

test('sources dispatch throws UNKNOWN for unknown source', async () => {
  await assert.rejects(() => sources.search('nope', 'q', 'mod', KEY, async () => ok({})), { code: 'UNKNOWN' });
  await assert.rejects(() => sources.getLatest('nope', 'id', KEY, async () => ok({})), { code: 'UNKNOWN' });
});

test('sources.search dispatches to modrinth and curseforge', async () => {
  const seen = [];
  const f = async (url) => {
    seen.push(new URL(url).hostname);
    return ok({ hits: [], data: [] });
  };
  assert.deepEqual(await sources.search('modrinth', 'q', 'mod', KEY, f), []);
  assert.deepEqual(await sources.search('curseforge', 'q', 'mod', KEY, f), []);
  assert.deepEqual(seen, ['api.modrinth.com', 'api.curseforge.com']);
});
