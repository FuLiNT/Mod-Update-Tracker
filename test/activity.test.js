'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { releases, perWeek } = require('../src/renderer/activity');

const DAY = 86400000;
const NOW = Date.parse('2026-12-11T12:00:00Z');
const at = (days) => new Date(NOW - days * DAY).toISOString();

test('releases are merged newest first; an entry without history shows its latest', () => {
  const entries = [
    { name: 'A', history: [{ publishedAt: at(10) }, { publishedAt: at(30) }] },
    { name: 'B', history: [], latest: { publishedAt: at(2) } },
    { name: 'C', history: [{ publishedAt: 'garbage' }] },
  ];
  assert.deepEqual(releases(entries).map((r) => r.entry.name), ['B', 'A', 'A']);
});

test('perWeek counts the last 12 weeks, newest last', () => {
  const items = [0, 1, 6, 7, 8, 20, 83, 84, 200].map((d) => ({ time: NOW - d * DAY }));
  const counts = perWeek(items, NOW);
  assert.equal(counts.length, 12);
  assert.equal(counts[11], 3); // days 0, 1, 6
  assert.equal(counts[10], 2); // 7, 8
  assert.equal(counts[9], 1); // 20
  assert.equal(counts[0], 1); // 83 is in the 12th week back; 84 and 200 are older
});
