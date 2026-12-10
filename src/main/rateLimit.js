'use strict';

const MAX_RETRIES = 3;
const DEFAULT_WAIT_S = 10;
const MAX_WAIT_S = 65; // Modrinth's window is one minute

const sleepFor = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function header(res, name) {
  return res.headers && typeof res.headers.get === 'function' ? res.headers.get(name) : null;
}

function waitMs(res) {
  const seconds = Number(header(res, 'x-ratelimit-reset') || header(res, 'retry-after'));
  return Math.min(seconds > 0 ? seconds : DEFAULT_WAIT_S, MAX_WAIT_S) * 1000;
}

/**
 * Wrap a fetch so "too many requests" (429) answers are waited out and retried. Every
 * request to a host that just said so holds back until its window resets.
 * @param {Function} fetchImpl
 * @param {{sleep?: (ms: number) => Promise<void>, now?: () => number}} [clock]
 * @returns {(url: string, init?: object) => Promise<any>}
 */
function createRateLimitedFetch(fetchImpl, { sleep = sleepFor, now = Date.now } = {}) {
  const blockedUntil = new Map(); // host -> time
  return async (url, init) => {
    const { host } = new URL(url);
    for (let attempt = 0; ; attempt += 1) {
      const pause = (blockedUntil.get(host) || 0) - now();
      if (pause > 0) await sleep(pause);
      const res = await fetchImpl(url, init);
      if (res.status !== 429 || attempt >= MAX_RETRIES) return res;
      blockedUntil.set(host, now() + waitMs(res));
    }
  };
}

module.exports = { createRateLimitedFetch };
