'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { compareVersions, releaseForVersion, collectVersions, averageGapDays } = require('../src/shared/insights');

const rel = (publishedAt, gameVersions) => ({ versionName: 'v', publishedAt, gameVersions, channel: 'release' });

test('compareVersions compares numerically', () => {
  assert.ok(compareVersions('1.21', '1.9') > 0);
  assert.ok(compareVersions('1.20.1', '1.20') > 0);
  assert.equal(compareVersions('1.20', '1.20.0'), 0);
});

test('collectVersions returns unique release versions, newest first, no snapshots', () => {
  const entries = [
    { latest: null, history: [rel('2026-01-01T00:00:00Z', ['1.20.1', '24w14a', '1.21'])] },
    { latest: rel('2026-01-01T00:00:00Z', ['1.21', '1.9']) }, // no history: falls back to latest
  ];
  assert.deepEqual(collectVersions(entries), ['1.21', '1.20.1', '1.9']);
});

test('releaseForVersion returns the newest matching release from history', () => {
  const newest = rel('2026-03-01T00:00:00Z', ['1.21']);
  const older = rel('2026-02-01T00:00:00Z', ['1.20.1']);
  const entry = { latest: newest, history: [newest, older] };
  assert.equal(releaseForVersion(entry, '1.20.1'), older);
  assert.equal(releaseForVersion(entry, '1.21'), newest);
  assert.equal(releaseForVersion(entry, '1.19'), null);
});

test('releaseForVersion falls back to latest when there is no history', () => {
  const latest = rel('2026-03-01T00:00:00Z', ['1.21']);
  assert.equal(releaseForVersion({ latest }, '1.21'), latest);
  assert.equal(releaseForVersion({ latest: null }, '1.21'), null);
});

test('averageGapDays is the mean gap over the newest releases', () => {
  const history = [
    rel('2026-01-31T00:00:00Z'), rel('2026-01-21T00:00:00Z'), rel('2026-01-01T00:00:00Z'),
  ];
  assert.equal(averageGapDays(history), 15);
  assert.equal(averageGapDays(history, 2), 10);
});

test('averageGapDays is null with fewer than two valid dates', () => {
  assert.equal(averageGapDays([]), null);
  assert.equal(averageGapDays([rel('2026-01-01T00:00:00Z')]), null);
  assert.equal(averageGapDays([rel('2026-01-01T00:00:00Z'), rel('nope')]), null);
  assert.equal(averageGapDays(undefined), null);
});

const { channelCounts } = require('../src/shared/insights');

test('channelCounts counts per channel, unknown counts as release', () => {
  const rs = [{ channel: 'release' }, { channel: 'beta' }, { channel: 'beta' }, { channel: 'alpha' }, { channel: 'weird' }, {}];
  assert.deepEqual(channelCounts(rs), { release: 3, beta: 2, alpha: 1 });
  assert.deepEqual(channelCounts([]), { release: 0, beta: 0, alpha: 0 });
});
