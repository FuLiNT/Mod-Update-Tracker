'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { makeError, codeForStatus } = require('../src/main/sources/errors');

test('makeError sets code and message', () => {
  const err = makeError('NOT_FOUND', 'missing');
  assert.ok(err instanceof Error);
  assert.equal(err.code, 'NOT_FOUND');
  assert.equal(err.message, 'missing');
});

test('makeError falls back to code as message', () => {
  assert.equal(makeError('NETWORK').message, 'NETWORK');
});

test('codeForStatus maps statuses', () => {
  assert.equal(codeForStatus(401), 'INVALID_KEY');
  assert.equal(codeForStatus(403), 'INVALID_KEY');
  assert.equal(codeForStatus(404), 'NOT_FOUND');
  assert.equal(codeForStatus(429), 'RATE_LIMITED');
  assert.equal(codeForStatus(500), 'UNKNOWN');
  assert.equal(codeForStatus(400), 'UNKNOWN');
});
