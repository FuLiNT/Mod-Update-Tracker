'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { relativeTime } = require('../src/shared/relativeTime');

const NOW = new Date('2026-06-15T12:00:00.000Z');
const ago = (ms) => new Date(NOW.getTime() - ms).toISOString();
const MIN = 60 * 1000;
const DAY = 24 * 60 * MIN;

test('3 days ago in English', () => {
  assert.equal(relativeTime(ago(3 * DAY), NOW, 'en'), '3 days ago');
});

test('3 days ago in Turkish', () => {
  assert.equal(relativeTime(ago(3 * DAY), NOW, 'tr'), '3 gün önce');
});

test('40 days ago is last month', () => {
  assert.equal(relativeTime(ago(40 * DAY), NOW, 'en'), 'last month');
});

test('400 days ago is last year', () => {
  assert.equal(relativeTime(ago(400 * DAY), NOW, 'en'), 'last year');
});

test('5 minutes ago in English', () => {
  assert.equal(relativeTime(ago(5 * MIN), NOW, 'en'), '5 minutes ago');
});

test('future date clamps to now', () => {
  const future = new Date(NOW.getTime() + 2 * DAY).toISOString();
  assert.equal(relativeTime(future, NOW, 'en'), 'now');
});

test('invalid date returns empty string', () => {
  assert.equal(relativeTime('not-a-date', NOW, 'en'), '');
});
