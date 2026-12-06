'use strict';

/**
 * Wrap a fetch so every request aborts after timeoutMs.
 * @param {typeof fetch} fetchImpl
 * @param {number} timeoutMs
 * @returns {(url: string, init?: object) => Promise<any>}
 */
function createFetchWithTimeout(fetchImpl = globalThis.fetch, timeoutMs = 15000) {
  return (url, init = {}) => {
    const timeout = AbortSignal.timeout(timeoutMs);
    const signal = init.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
    return fetchImpl(url, { ...init, signal });
  };
}

module.exports = { createFetchWithTimeout };
