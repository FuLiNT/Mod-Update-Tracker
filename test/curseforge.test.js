'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const cf = require('../src/main/sources/curseforge');

function fakeFetch(responses) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, init });
    const r = typeof responses === 'function' ? responses(url) : responses;
    if (r instanceof Error) throw r;
    return {
      ok: r.status === undefined || (r.status >= 200 && r.status < 300),
      status: r.status === undefined ? 200 : r.status,
      json: async () => {
        if (r.badJson) throw new Error('bad json');
        return r.body;
      },
    };
  };
  fn.calls = calls;
  return fn;
}

const KEY = 'test-key';

test('search: empty apiKey rejects NO_API_KEY without a request', async () => {
  const f = fakeFetch({ body: {} });
  for (const k of ['', '   ', undefined]) {
    await assert.rejects(cf.search('jei', 'mod', k, f), { code: 'NO_API_KEY' });
  }
  assert.equal(f.calls.length, 0);
});

test('getLatest: empty apiKey rejects NO_API_KEY without a request', async () => {
  const f = fakeFetch({ body: {} });
  await assert.rejects(cf.getLatest('1', ' ', f), { code: 'NO_API_KEY' });
  assert.equal(f.calls.length, 0);
});

test('search: empty query returns [] with no request', async () => {
  const f = fakeFetch({ body: {} });
  assert.deepEqual(await cf.search('  ', 'mod', KEY, f), []);
  assert.equal(f.calls.length, 0);
});

test('search: URL has constants and encoded query, sends x-api-key, maps hits', async () => {
  const f = fakeFetch({
    body: {
      data: [
        { id: 238222, name: 'JEI', summary: 'Items', logo: { thumbnailUrl: 'http://i/x.png' } },
        { id: 5, name: 'No Logo', summary: null, logo: null },
      ],
    },
  });
  const out = await cf.search('a b&c', 'mod', KEY, f);
  const { url, init } = f.calls[0];
  assert.ok(url.startsWith('https://api.curseforge.com/v1/mods/search?'));
  assert.ok(url.includes('gameId=432'));
  assert.ok(url.includes('classId=6'));
  assert.ok(url.includes('searchFilter=a%20b%26c'));
  assert.ok(url.includes('pageSize=10'));
  assert.equal(init.headers['x-api-key'], KEY);
  assert.deepEqual(out[0], {
    source: 'curseforge', projectId: '238222', name: 'JEI', kind: 'mod', summary: 'Items', iconUrl: 'http://i/x.png',
  });
  assert.equal(out[1].iconUrl, null);
  assert.equal(out[1].summary, '');
});

test('search: modpack uses class 4471', async () => {
  const f = fakeFetch({ body: { data: [] } });
  await cf.search('x', 'modpack', KEY, f);
  assert.ok(f.calls[0].url.includes('classId=4471'));
});

test('search: non-array body returns []', async () => {
  assert.deepEqual(await cf.search('x', 'mod', KEY, fakeFetch({ body: null })), []);
  assert.deepEqual(await cf.search('x', 'mod', KEY, fakeFetch({ body: { data: 'no' } })), []);
});

test('getLatest: picks newest fileDate, filters versions, maps channel, sends key', async () => {
  const f = fakeFetch({
    body: {
      data: {
        latestFiles: [
          { displayName: 'old', fileDate: '2024-01-01T00:00:00Z', gameVersions: ['1.20.1'], releaseType: 1 },
          { displayName: 'new', fileDate: '2024-06-01T00:00:00Z', gameVersions: ['Forge', '1.20.4', '1.21', 'Fabric', '1.20.4-Snapshot'], releaseType: 2 },
          { displayName: 'bad', fileDate: 'garbage', gameVersions: [], releaseType: 1 },
        ],
      },
    },
  });
  const out = await cf.getLatest('a/b', KEY, f);
  assert.ok(f.calls[0].url.endsWith('/v1/mods/a%2Fb'));
  assert.equal(f.calls[0].init.headers['x-api-key'], KEY);
  assert.deepEqual(out, {
    versionName: 'new', publishedAt: '2024-06-01T00:00:00Z', gameVersions: ['1.20.4', '1.21'], channel: 'beta',
  });
});

test('getLatest: alpha, unknown type and fileName fallback', async () => {
  const mk = (rt) => fakeFetch({ body: { data: { latestFiles: [{ fileName: 'f.jar', fileDate: '2024-01-01T00:00:00Z', releaseType: rt }] } } });
  assert.equal((await cf.getLatest('1', KEY, mk(3))).channel, 'alpha');
  const r = await cf.getLatest('1', KEY, mk(9));
  assert.equal(r.channel, 'release');
  assert.equal(r.versionName, 'f.jar');
  assert.deepEqual(r.gameVersions, []);
});

test('getLatest: empty or missing latestFiles returns null', async () => {
  assert.equal(await cf.getLatest('1', KEY, fakeFetch({ body: { data: { latestFiles: [] } } })), null);
  assert.equal(await cf.getLatest('1', KEY, fakeFetch({ body: { data: {} } })), null);
  assert.equal(await cf.getLatest('1', KEY, fakeFetch({ body: null })), null);
});

test('error mapping', async () => {
  const cases = [[401, 'INVALID_KEY'], [403, 'INVALID_KEY'], [404, 'NOT_FOUND'], [429, 'RATE_LIMITED'], [500, 'UNKNOWN']];
  for (const [status, code] of cases) {
    await assert.rejects(cf.getLatest('1', KEY, fakeFetch({ status })), { code });
    await assert.rejects(cf.search('x', 'mod', KEY, fakeFetch({ status })), { code });
  }
  await assert.rejects(cf.getLatest('1', KEY, fakeFetch(new Error('down'))), { code: 'NETWORK' });
  await assert.rejects(cf.getLatest('1', KEY, fakeFetch({ badJson: true })), { code: 'UNKNOWN' });
});

test('getJson: TimeoutError while reading body maps to NETWORK, SyntaxError to UNKNOWN', async () => {
  const mk = (err) => async () => ({ ok: true, status: 200, json: async () => { throw err; } });
  const timeout = new Error('timed out');
  timeout.name = 'TimeoutError';
  await assert.rejects(cf.getLatest('1', KEY, mk(timeout)), { code: 'NETWORK' });
  await assert.rejects(cf.getLatest('1', KEY, mk(new SyntaxError('bad'))), { code: 'UNKNOWN' });
});

test('getInfo: history newest first, filtered versions, stats, https page link', async () => {
  const f = fakeFetch({
    body: {
      data: {
        downloadCount: 5000, thumbsUpCount: 42,
        links: { websiteUrl: 'https://www.curseforge.com/minecraft/mc-mods/x' },
        latestFiles: [
          { displayName: 'old', fileDate: '2026-01-01T00:00:00Z', gameVersions: ['1.20.1', 'Forge'], releaseType: 1 },
          { displayName: 'new', fileDate: '2026-03-01T00:00:00Z', gameVersions: ['1.21', 'NeoForge'], releaseType: 2 },
        ],
      },
    },
  });
  const info = await cf.getInfo('9', KEY, f);
  assert.deepEqual(info.history.map((r) => r.versionName), ['new', 'old']);
  assert.deepEqual(info.history[1].gameVersions, ['1.20.1']);
  assert.equal(info.latest.channel, 'beta');
  assert.deepEqual(info.stats, { downloads: 5000, likes: 42 });
  assert.equal(info.url, 'https://www.curseforge.com/minecraft/mc-mods/x');
  assert.equal(f.calls.length, 1);
});

test('getInfo: missing stats, non-https link and empty files', async () => {
  const info = await cf.getInfo('9', KEY, fakeFetch({ body: { data: { links: { websiteUrl: 'http://x' }, latestFiles: [] } } }));
  assert.equal(info.stats, null);
  assert.equal(info.url, null);
  assert.equal(info.latest, null);
  assert.deepEqual(info.history, []);
});

test('getInfo: empty apiKey rejects NO_API_KEY without a request', async () => {
  const f = fakeFetch({ body: {} });
  await assert.rejects(cf.getInfo('9', ' ', f), { code: 'NO_API_KEY' });
  assert.equal(f.calls.length, 0);
});
