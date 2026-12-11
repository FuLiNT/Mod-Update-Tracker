'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { score, rank } = require('../src/renderer/palette');

test('letters must appear in order; nothing else matches', () => {
  assert.ok(score('crt', 'Create') >= 0);
  assert.equal(score('xyz', 'Create'), -1);
  assert.equal(score('etc', 'Create'), -1);
  assert.equal(score('', 'anything'), 0);
});

test('a word start and a run of letters beat scattered letters', () => {
  assert.ok(score('cre', 'Create') > score('cre', 'Xaero Cleaner Mod'));
  assert.ok(score('rails', 'Create: Steam n Rails') > score('rails', 'Rather Idle Lanterns Sign'));
});

test('case and Turkish dotless i do not matter', () => {
  assert.ok(score('ISIK', 'ışık') >= 0);
  assert.ok(score('CREATE', 'create') >= 0);
});

test('rank orders by score and drops misses', () => {
  const items = [{ label: 'Refresh' }, { label: 'Settings' }, { label: 'Create' }, { label: 'Referee' }];
  assert.deepEqual(rank(items, 'ref').map((i) => i.label), ['Refresh', 'Referee']);
});
