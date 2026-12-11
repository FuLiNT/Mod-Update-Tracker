'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { loadWindowState, saveWindowState } = require('../src/main/windowState');

const SCREEN = [{ x: 0, y: 0, width: 1920, height: 1040 }];
const file = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mut-ws-')), 'w.json');

test('a saved window comes back with its size and place', () => {
  const f = file();
  saveWindowState(f, { x: 100, y: 50, width: 1200, height: 800, maximized: true });
  assert.deepEqual(loadWindowState(f, SCREEN), { x: 100, y: 50, width: 1200, height: 800, maximized: true });
});

test('a place no screen shows is dropped but the size stays', () => {
  const f = file();
  saveWindowState(f, { x: 5000, y: 50, width: 1200, height: 800 });
  assert.deepEqual(loadWindowState(f, SCREEN), { width: 1200, height: 800, maximized: false });
});

test('missing, broken or absurd files give null', () => {
  const f = file();
  assert.equal(loadWindowState(f, SCREEN), null);
  fs.writeFileSync(f, '{nope');
  assert.equal(loadWindowState(f, SCREEN), null);
  saveWindowState(f, { width: 10, height: 10 });
  assert.equal(loadWindowState(f, SCREEN), null);
  saveWindowState(f, { width: '1200', height: 800 });
  assert.equal(loadWindowState(f, SCREEN), null);
});
