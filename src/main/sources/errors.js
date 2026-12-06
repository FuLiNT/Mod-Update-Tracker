'use strict';

/**
 * Stable error codes: NETWORK, NOT_FOUND, NO_API_KEY, INVALID_KEY, RATE_LIMITED, UNKNOWN.
 * @param {string} code
 * @param {string} [message]
 * @returns {Error}
 */
function makeError(code, message) {
  const err = new Error(message || code);
  err.code = code;
  return err;
}

/**
 * Map a non-ok HTTP status to a stable error code.
 * @param {number} status
 * @returns {string}
 */
function codeForStatus(status) {
  if (status === 401 || status === 403) return 'INVALID_KEY';
  if (status === 404) return 'NOT_FOUND';
  if (status === 429) return 'RATE_LIMITED';
  return 'UNKNOWN';
}

module.exports = { makeError, codeForStatus };
