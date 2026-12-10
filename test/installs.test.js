'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createStore, normalizeEntry } = require('../src/main/store');
const { createHandlers } = require('../src/main/handlers');
const { hashJars } = require('../src/main/modsFolder');

const sha1 = (buf) => crypto.createHash('sha1').update(buf).digest('hex');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mut-inst-'));
const json = (body) => ({ ok: true, status: 200, json: async () => body });

const NEW = Buffer.from('new jar');
const version = (id, number, date) => ({
  id, project_id: 'P', version_number: number, date_published: date, version_type: 'release', game_versions: ['1.21'], loaders: ['fabric'],
  files: [{ url: 'https://cdn.modrinth.com/data/P/x.jar', filename: `P-${number}.jar`, primary: true, hashes: { sha1: sha1(NEW) } }],
});
const V1 = version('v1', '1.0', '2026-01-01T00:00:00Z');
const V2 = version('v2', '2.0', '2026-02-01T00:00:00Z');

async function fetchFn(url) {
  if (url.endsWith('/version_files')) return json({ [sha1('old')]: V1 });
  if (url.includes('/v2/projects?')) return json([{ id: 'P', title: 'Mod P', project_type: 'mod' }]);
  if (url.endsWith('/project/P/version')) return json([V1, V2]);
  if (url.endsWith('/version/v2')) return json(V2);
  if (url.startsWith('https://cdn.')) return { ok: true, status: 200, arrayBuffer: async () => NEW };
  return json({});
}

function instance() {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'P-1.0.jar'), 'old');
  return dir;
}

async function twoInstances() {
  const store = createStore(path.join(tmp(), 'd.json'));
  const handlers = createHandlers({ store, fetchFn, now: () => new Date('2026-12-10T00:00:00Z') });
  const a = instance();
  const b = instance();
  await handlers.importMods(await hashJars(a), a);
  await handlers.createList('B');
  await handlers.importMods(await hashJars(b), b);
  return { handlers, store, a, b };
}

test('each list remembers its own folder and updates only that one', async () => {
  const { handlers, a, b } = await twoInstances();
  let data = await handlers.setActiveList('main');
  assert.equal(data.entries[0].installed.dir, a);
  await handlers.installUpdate('modrinth:P');
  assert.deepEqual(fs.readdirSync(a).sort(), ['P-1.0.jar.old', 'P-2.0.jar']);
  assert.deepEqual(fs.readdirSync(b), ['P-1.0.jar']);
  data = await handlers.setActiveList('list-1');
  assert.equal(data.entries[0].installed.dir, b);
  assert.equal(data.entries[0].installed.versionName, '1.0');
  assert.equal((await handlers.restoreUpdate('modrinth:P')).error, 'NOT_FOUND');
});

test('update all and the table follow the active list', async () => {
  const { handlers, a, b } = await twoInstances();
  assert.deepEqual((await handlers.installAll()).done, ['Mod P']);
  assert.deepEqual(fs.readdirSync(a), ['P-1.0.jar']);
  assert.equal(fs.readdirSync(b).length, 2);
});

test('leaving or deleting a list forgets its install, so a reused list id starts clean', async () => {
  const { handlers, store } = await twoInstances();
  await handlers.deleteList('list-1');
  assert.deepEqual(Object.keys(store.load().entries[0].installs), ['main']);
  await handlers.createList('C'); // takes the id list-1 again
  let data = await handlers.addEntry({ source: 'modrinth', projectId: 'P', name: 'Mod P', kind: 'mod' });
  assert.equal(data.entries[0].installed, null);
  await handlers.setActiveList('main');
  await handlers.removeEntry('modrinth:P');
  assert.deepEqual(store.load().entries[0].installs, {});
});

test('old data: the install is kept only when the entry is in a single list', () => {
  const installed = { versionName: '1', dir: 'C:\\x', file: 'a.jar' };
  assert.deepEqual(normalizeEntry({ id: 'a', installed, lists: ['list-2'] }).installs, { 'list-2': installed });
  const shared = normalizeEntry({ id: 'a', installed, lists: ['main', 'list-2'] });
  assert.deepEqual(shared.installs, {});
  assert.equal('installed' in shared, false);
  assert.deepEqual(normalizeEntry({ id: 'a' }).installs, {});
});

test('the saved file holds the per-list map, not the active list view', async () => {
  const { store } = await twoInstances();
  const [entry] = store.load().entries;
  assert.equal('installed' in entry, false);
  assert.deepEqual(Object.keys(entry.installs).sort(), ['list-1', 'main']);
});
