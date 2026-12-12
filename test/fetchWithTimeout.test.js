'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createFetchWithTimeout } = require('../src/main/fetchWithTimeout');

// The abort timer does not keep Node running, and a stalled fake holds nothing open either.
// The app always has something running; a test has to hold the process itself.
function keepAlive(t) {
  const hold = setTimeout(() => {}, 10000);
  t.after(() => clearTimeout(hold));
}

test('passes an AbortSignal and preserves init fields', async () => {
  let seen;
  const fake = async (url, init) => {
    seen = { url, init };
    return { ok: true };
  };
  const f = createFetchWithTimeout(fake, 1000);
  await f('https://x.test/a', { headers: { A: '1' } });
  assert.equal(seen.url, 'https://x.test/a');
  assert.deepEqual(seen.init.headers, { A: '1' });
  assert.ok(seen.init.signal instanceof AbortSignal);
});

test('works without init', async () => {
  let seen;
  const f = createFetchWithTimeout(async (url, init) => { seen = init; return {}; }, 1000);
  await f('https://x.test/a');
  assert.ok(seen.signal instanceof AbortSignal);
});

test('rejects with TimeoutError when the request stalls', async (t) => {
  keepAlive(t);
  const stalled = (url, init) => new Promise((resolve, reject) => {
    init.signal.addEventListener('abort', () => reject(init.signal.reason));
  });
  const f = createFetchWithTimeout(stalled, 20);
  await assert.rejects(f('https://x.test/a'), { name: 'TimeoutError' });
});

test('caller signal abort also rejects', async (t) => {
  keepAlive(t);
  const stalled = (url, init) => new Promise((resolve, reject) => {
    init.signal.addEventListener('abort', () => reject(init.signal.reason));
  });
  const ctrl = new AbortController();
  const f = createFetchWithTimeout(stalled, 5000);
  const p = f('https://x.test/a', { signal: ctrl.signal });
  ctrl.abort();
  await assert.rejects(p, { name: 'AbortError' });
});
