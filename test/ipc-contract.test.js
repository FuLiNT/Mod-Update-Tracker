'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { CHANNELS } = require('../src/main/ipcChannels');

const read = (name) => fs.readFileSync(path.join(__dirname, '..', 'src', 'main', name), 'utf8');

test('channels are frozen and non-empty', () => {
  assert.ok(Object.isFrozen(CHANNELS));
  assert.deepEqual(Object.keys(CHANNELS).sort(), [
    'addEntry', 'addGame', 'addMany', 'choosePrism', 'createList', 'deleteList', 'exportBackup', 'exportCsv', 'exportList', 'findCreators', 'findGames', 'followCreator', 'getChangelog', 'getContents',
    'getDependencies', 'getState', 'importBackup', 'importList', 'importMods', 'importWorkshop', 'installAll', 'installUpdate', 'markSeen', 'openUrl',
    'prismImport', 'refreshAll', 'removeEntry', 'removeGame', 'removeMany', 'restoreUpdate', 'saveSettings', 'search', 'searchCreators', 'setActiveList', 'setGame', 'setGameOrder', 'unfollowCreator', 'updateEntry',
  ]);
});

test('preload uses every channel string literal', () => {
  const preload = read('preload.js');
  for (const value of Object.values(CHANNELS)) {
    assert.ok(preload.includes(`'${value}'`), `preload missing ${value}`);
  }
});

test('preload exposes window.api methods named like the keys', () => {
  const preload = read('preload.js');
  assert.ok(preload.includes("exposeInMainWorld('api'"));
  for (const key of Object.keys(CHANNELS)) {
    assert.match(preload, new RegExp(`\\b${key}\\s*:`), `preload missing api.${key}`);
  }
});

test('main registers every channel via ipcMain.handle', () => {
  const main = read('main.js');
  for (const key of Object.keys(CHANNELS)) {
    assert.ok(main.includes(`ipcMain.handle(CHANNELS.${key}`), `main missing handler for ${key}`);
  }
});
