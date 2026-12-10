'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createRateLimitedFetch } = require('../src/main/rateLimit');
const modrinth = require('../src/main/sources/modrinth');
const tracker = require('../src/main/tracker');

const response = (status, headers = {}) => ({
  ok: status < 300, status, headers: { get: (name) => (name in headers ? headers[name] : null) },
});

// A fake clock: sleeping only advances time and records how long was asked for.
function clock() {
  const waits = [];
  let time = 0;
  return { waits, now: () => time, sleep: async (ms) => { waits.push(ms); time += ms; } };
}

test('a 429 is retried after the time the server asks for', async () => {
  const c = clock();
  const answers = [response(429, { 'x-ratelimit-reset': '7' }), response(200)];
  const fetchFn = createRateLimitedFetch(async () => answers.shift(), c);
  assert.equal((await fetchFn('https://a.example/x')).status, 200);
  assert.deepEqual(c.waits, [7000]);
});

test('Retry-After works too, and the wait is capped', async () => {
  const c = clock();
  const answers = [response(429, { 'retry-after': '3' }), response(429, { 'retry-after': '9999' }), response(200)];
  const fetchFn = createRateLimitedFetch(async () => answers.shift(), c);
  await fetchFn('https://a.example/x');
  assert.deepEqual(c.waits, [3000, 65000]);
});

test('it gives up after three retries and returns the 429', async () => {
  const c = clock();
  let calls = 0;
  const fetchFn = createRateLimitedFetch(async () => { calls += 1; return response(429); }, c);
  assert.equal((await fetchFn('https://a.example/x')).status, 429);
  assert.equal(calls, 4);
  assert.equal(c.waits.length, 3);
});

test('later requests to a limited host wait, other hosts do not', async () => {
  const sleeping = []; // resolvers: nobody wakes until the test says so
  const answers = [response(429, { 'x-ratelimit-reset': '10' })];
  const seen = [];
  const fetchFn = createRateLimitedFetch(async (url) => {
    seen.push(new URL(url).pathname);
    return answers.shift() || response(200);
  }, { now: () => 0, sleep: () => new Promise((resolve) => sleeping.push(resolve)) });
  const settle = () => new Promise((resolve) => setImmediate(resolve));

  const first = fetchFn('https://one.example/first');
  await settle();
  await fetchFn('https://two.example/other');
  const second = fetchFn('https://one.example/second');
  await settle();
  assert.deepEqual(seen, ['/first', '/other']);
  assert.equal(sleeping.length, 2);
  sleeping.forEach((wake) => wake());
  await Promise.all([first, second]);
  assert.equal(seen.length, 4);
});

test('getInfo with known stats makes only the version request', async () => {
  const urls = [];
  const info = await modrinth.getInfo('P', async (url) => {
    urls.push(url);
    return { ok: true, status: 200, json: async () => [] };
  }, { downloads: 5, followers: 2 });
  assert.equal(urls.length, 1);
  assert.deepEqual(info.stats, { downloads: 5, followers: 2 });
});

test('refreshing many Modrinth entries fetches their stats in one request', async () => {
  const urls = [];
  const fetchFn = async (url) => {
    urls.push(url);
    const body = url.includes('/projects?ids=') ? ['a', 'b', 'c'].map((id) => ({ id, downloads: 10, followers: 1 })) : [];
    return { ok: true, status: 200, json: async () => body };
  };
  const entries = ['a', 'b', 'c'].map((id) => ({ id: `modrinth:${id}`, source: 'modrinth', projectId: id }));
  const out = await tracker.refreshAll(entries, {}, fetchFn, new Date());
  assert.equal(urls.length, 4);
  assert.deepEqual(out.map((e) => e.stats), Array(3).fill({ downloads: 10, followers: 1 }));
});
