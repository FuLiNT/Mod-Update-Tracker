'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// Classic <script> tags share one global lexical scope, so a top-level `const` repeated
// across files is a SyntaxError that Node's per-file modules never show.
test('shared scripts load together as classic scripts, in index.html order', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'index.html'), 'utf8');
  const scripts = [...html.matchAll(/<script src="([^"]+)"/g)].map((m) => m[1]).filter((s) => s.startsWith('../shared/'));
  assert.ok(scripts.length >= 5);
  const context = vm.createContext({});
  for (const src of scripts) {
    const file = path.join(__dirname, '..', 'src', 'renderer', src);
    vm.runInContext(fs.readFileSync(file, 'utf8'), context, { filename: src });
  }
  for (const name of ['ModTrackerLocales', 'ModTrackerI18n', 'ModTrackerRelativeTime', 'ModTrackerInsights']) {
    assert.ok(context[name], `${name} not defined`);
  }
});
