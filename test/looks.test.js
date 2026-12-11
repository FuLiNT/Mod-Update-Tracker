'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createStore, normalizeEntry } = require('../src/main/store');
const { createHandlers } = require('../src/main/handlers');

function app() {
  const store = createStore(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mut-lk-')), 'd.json'));
  const handlers = createHandlers({ store, fetchFn: async () => ({ ok: false, status: 500, json: async () => ({}) }), now: () => new Date('2026-12-11T00:00:00Z') });
  return { store, handlers };
}

test('appearance settings are validated; bad values keep what was set', async () => {
  const { handlers } = app();
  let data = await handlers.saveSettings({
    language: 'en', curseforgeApiKey: '', density: 'compact', textSize: 'huge', ambient: false, glass: 'yes', layout: 'cards', corners: 'round',
  });
  assert.deepEqual(
    [data.settings.density, data.settings.textSize, data.settings.ambient, data.settings.glass, data.settings.layout, data.settings.corners],
    ['compact', 'normal', false, true, 'cards', 'round'],
  );
  data = await handlers.saveSettings({ language: 'en', curseforgeApiKey: '' }); // nothing sent: nothing changes
  assert.equal(data.settings.density, 'compact');
  assert.equal(data.settings.ambient, false);
});

function seed(store, lists, entries, creators = []) {
  const data = store.load();
  data.lists.push(...lists);
  data.entries = entries.map((e) => normalizeEntry({ kind: 'mod', source: 'modrinth', name: e.id, ...e }));
  data.creators = creators;
  store.save(data);
}

test('backup: export leaves out settings and keys, import merges and renames a clashing list', async () => {
  const a = app();
  seed(a.store, [{ id: 'list-1', name: 'Server', game: 'minecraft' }], [
    { id: 'modrinth:A', projectId: 'A', lists: ['main', 'list-1'], installs: { 'list-1': { versionName: '1', dir: 'D', file: 'a.jar' } }, note: 'hello' },
  ], [{ id: 'minecraft:modrinth:U1', game: 'minecraft', source: 'modrinth', creatorId: 'U1', name: 'alice', projects: [] }]);
  const data = a.store.load();
  data.settings.curseforgeApiKey = 'SECRET';
  a.store.save(data);
  const text = await a.handlers.exportBackup();
  assert.ok(!text.includes('SECRET'));
  assert.equal('settings' in JSON.parse(text), false);

  const b = app();
  seed(b.store, [{ id: 'list-1', name: 'Other', game: 'minecraft' }], [{ id: 'modrinth:B', projectId: 'B', lists: ['list-1'] }]);
  const res = await b.handlers.importBackup(text);
  assert.equal(res.count, 1);
  const merged = b.store.load();
  assert.deepEqual(merged.lists.filter((l) => !['main', 'terraria', 'zomboid'].includes(l.id)).map((l) => [l.id, l.name]), [['list-1', 'Other'], ['list-2', 'Server']]);
  const entry = merged.entries.find((e) => e.id === 'modrinth:A');
  assert.deepEqual(entry.lists.sort(), ['list-2', 'main']);
  assert.deepEqual(entry.installs, {}); // machine-local paths are not taken from a backup file
  assert.equal(entry.note, 'hello');
  assert.deepEqual(merged.entries.find((e) => e.id === 'modrinth:B').lists, ['list-1']);
  assert.equal(merged.creators.length, 1);

  // Again: nothing doubles.
  await b.handlers.importBackup(text);
  assert.equal(b.store.load().entries.length, 2);
  assert.equal(b.store.load().lists.length, 5);
});

test('backup: a file that is not a backup is refused', async () => {
  const { handlers } = app();
  assert.deepEqual(await handlers.importBackup('{not json'), { error: 'BAD_FILE' });
  assert.deepEqual(await handlers.importBackup('{"format":"other"}'), { error: 'BAD_FILE' });
});
