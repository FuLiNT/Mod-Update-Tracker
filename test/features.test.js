'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { createStore } = require('../src/main/store');
const { createHandlers } = require('../src/main/handlers');
const { serializeList, parseList } = require('../src/main/share');
const { hashJars } = require('../src/main/modsFolder');
const { htmlToText, compatOf } = require('../src/main/sources/text');
const modrinth = require('../src/main/sources/modrinth');
const cf = require('../src/main/sources/curseforge');
const { supports, releasesSince, availableUpdate, releaseForVersion, collectVersions } = require('../src/shared/insights');

const NOW = new Date('2026-06-01T00:00:00.000Z');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mut-feat-'));
const ok = (body) => ({ ok: true, status: 200, json: async () => body });

const version = (id, projectId, date, extra = {}) => ({
  id, project_id: projectId, version_number: id, date_published: date, version_type: 'release',
  game_versions: ['1.21.1'], loaders: ['fabric'], dependencies: [], ...extra,
});

// Small fake Modrinth with two mods and a modpack.
function fakeModrinth() {
  const projects = {
    A: { id: 'A', title: 'Alpha Mod', project_type: 'mod', icon_url: null },
    B: { id: 'B', title: 'Beta Lib', project_type: 'mod', icon_url: null },
    P: { id: 'P', title: 'Pack', project_type: 'modpack', icon_url: null },
  };
  const versions = {
    A: [version('a2', 'A', '2026-03-01T00:00:00Z', { dependencies: [{ project_id: 'B', dependency_type: 'required' }, { project_id: 'Z', dependency_type: 'optional' }] }), version('a1', 'A', '2026-01-01T00:00:00Z')],
    B: [version('b1', 'B', '2026-02-01T00:00:00Z')],
    P: [version('p1', 'P', '2026-02-01T00:00:00Z', { dependencies: [{ project_id: 'B', dependency_type: 'embedded' }, { project_id: null, file_name: 'x.zip', dependency_type: 'embedded' }] })],
  };
  return async (url, init) => {
    const u = new URL(url);
    if (u.pathname.endsWith('/version_files')) {
      const { hashes } = JSON.parse(init.body);
      return ok(Object.fromEntries(hashes.filter((h) => h === 'hash-a').map((h) => [h, versions.A[1]])));
    }
    if (u.pathname.endsWith('/projects')) return ok(JSON.parse(u.searchParams.get('ids')).map((id) => projects[id]).filter(Boolean));
    const list = /\/project\/([^/]+)\/version$/.exec(u.pathname);
    if (list) return ok(versions[list[1]] || []);
    const one = /\/version\/([^/]+)$/.exec(u.pathname);
    if (one) return ok({ changelog: `notes for ${one[1]}` });
    return ok({ downloads: 1, followers: 1 });
  };
}

function setup() {
  const store = createStore(path.join(tmp(), 'd.json'));
  const handlers = createHandlers({ store, fetchFn: fakeModrinth(), now: () => NOW });
  return { store, handlers };
}

const result = (projectId, kind = 'mod') => ({ source: 'modrinth', projectId, name: projectId, kind });

test('lists: add, switch, shared membership, remove and delete', async () => {
  const { handlers } = setup();
  await handlers.addEntry(result('A'));
  let data = await handlers.createList('  Server  ');
  const server = data.activeList;
  assert.equal(data.lists[1].name, 'Server');
  data = await handlers.addEntry(result('A'));
  assert.deepEqual(data.entries[0].lists, ['main', server]);
  await handlers.addEntry(result('B'));
  data = await handlers.removeEntry('modrinth:A'); // only leaves the server list
  assert.deepEqual(data.entries.find((e) => e.id === 'modrinth:A').lists, ['main']);
  data = await handlers.deleteList(server);
  assert.deepEqual(data.entries.map((e) => e.id), ['modrinth:A']); // B was only in that list
  assert.equal(data.activeList, 'main');
  assert.equal((await handlers.deleteList('main')).lists.length, 1);
  assert.equal((await handlers.createList('   ')).lists.length, 1);
  assert.equal((await handlers.setActiveList('nope')).activeList, 'main');
});

test('filmed status records the date and clears it when changed back', async () => {
  const { handlers } = setup();
  await handlers.addEntry(result('A'));
  let data = await handlers.updateEntry('modrinth:A', { status: 'filmed' });
  assert.equal(data.entries[0].filmedAt, NOW.toISOString());
  data = await handlers.updateEntry('modrinth:A', { status: 'queued' });
  assert.equal(data.entries[0].filmedAt, null);
});

test('changelog, dependencies and modpack contents', async () => {
  const { handlers } = setup();
  await handlers.addEntry(result('A'));
  await handlers.addEntry(result('P', 'modpack'));
  assert.deepEqual(await handlers.getChangelog('modrinth:A', 'a2'), { text: 'notes for a2' });
  assert.deepEqual(await handlers.getChangelog('modrinth:A', 'made-up'), { error: 'NOT_FOUND' });
  let deps = await handlers.getDependencies('modrinth:A');
  assert.deepEqual(deps.items.map((d) => [d.name, d.tracked]), [['Beta Lib', false]]);
  await handlers.addEntry(result('B'));
  deps = await handlers.getDependencies('modrinth:A');
  assert.equal(deps.items[0].tracked, true);
  assert.deepEqual(await handlers.getContents('modrinth:P'), { names: ['Beta Lib'], files: ['x.zip'] });
  assert.deepEqual(await handlers.getContents('modrinth:A'), { error: 'NOT_FOUND' });
});

test('importMods adds recognised files with their installed version', async () => {
  const { handlers } = setup();
  const res = await handlers.importMods([{ file: 'alpha.jar', sha1: 'hash-a' }, { file: 'mystery.jar', sha1: 'nope' }]);
  assert.equal(res.total, 2);
  assert.equal(res.found, 1);
  assert.deepEqual(res.unknown, ['mystery.jar']);
  const [entry] = res.data.entries;
  assert.equal(entry.name, 'Alpha Mod');
  assert.equal(entry.installed.versionName, 'a1');
  assert.equal(availableUpdate(entry).versionName, 'a2');
});

test('export then import round-trips a list without settings', async () => {
  const first = setup();
  await first.handlers.saveSettings({ language: 'en', curseforgeApiKey: 'SECRET' });
  await first.handlers.addEntry(result('A'));
  await first.handlers.updateEntry('modrinth:A', { status: 'filmed', note: 'hi' });
  const text = await first.handlers.exportList();
  assert.ok(!text.includes('SECRET'));
  const second = setup();
  const res = await second.handlers.importList(text);
  assert.equal(res.count, 1);
  const [entry] = res.data.entries;
  assert.equal(entry.note, 'hi');
  assert.equal(entry.status, 'filmed');
  assert.equal(entry.filmedAt, NOW.toISOString());
  assert.equal(entry.latest.versionName, 'a2');
  assert.deepEqual(await second.handlers.importList('nonsense'), { error: 'BAD_FILE' });
});

test('parseList rejects other files and drops bad items', () => {
  assert.equal(parseList('{}'), null);
  assert.equal(parseList('not json'), null);
  const text = serializeList('x', [{ source: 'modrinth', projectId: 'A', name: 'A', kind: 'mod' }]);
  const doc = JSON.parse(text);
  doc.items.push({ source: 'evil', projectId: 'B', name: 'B' }, null, { source: 'modrinth', projectId: '', name: 'C' });
  assert.equal(parseList(`\uFEFF${JSON.stringify(doc)}`).items.length, 1);
});

test('the API key is written encrypted and read back', () => {
  const file = path.join(tmp(), 'd.json');
  const codec = {
    encrypt: (s) => Buffer.from(s).toString('base64'),
    decrypt: (b) => Buffer.from(b, 'base64').toString(),
  };
  const store = createStore(file, codec);
  const data = store.load();
  data.settings.curseforgeApiKey = 'SECRET';
  store.save(data);
  assert.ok(!fs.readFileSync(file, 'utf8').includes('SECRET'));
  assert.equal(store.load().settings.curseforgeApiKey, 'SECRET');
  // a plain-text file from an older version still loads
  fs.writeFileSync(file, JSON.stringify({ settings: { curseforgeApiKey: 'OLD' } }));
  assert.equal(store.load().settings.curseforgeApiKey, 'OLD');
  // an undecryptable blob is not destroyed by saving other data
  fs.writeFileSync(file, JSON.stringify({ settings: { curseforgeApiKeyEnc: 'zzz' } }));
  const broken = createStore(file, { encrypt: codec.encrypt, decrypt: () => { throw new Error('no'); } });
  const loaded = broken.load();
  assert.equal(loaded.settings.curseforgeApiKey, '');
  broken.save(loaded);
  assert.ok(fs.readFileSync(file, 'utf8').includes('zzz'));
});

test('hashJars hashes only .jar files', async () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'a.jar'), 'abc');
  fs.writeFileSync(path.join(dir, 'b.jar.disabled'), 'abc');
  fs.writeFileSync(path.join(dir, 'c.txt'), 'abc');
  fs.mkdirSync(path.join(dir, 'd.jar'));
  assert.deepEqual(await hashJars(dir), [{ file: 'a.jar', sha1: crypto.createHash('sha1').update('abc').digest('hex') }]);
});

test('htmlToText and compatOf', () => {
  assert.equal(htmlToText('<p>Hi &amp; bye</p><ul><li>one</li></ul><script>x()</script>'), 'Hi & bye\n\n• one');
  assert.deepEqual(compatOf([{ gameVersions: ['1.21', '24w01a'], loaders: [] }, { gameVersions: ['1.20.1'], loaders: ['forge'] }]), ['1.21|*', '1.20.1|forge']);
});

test('version, loader, filmed and installed insights', () => {
  const r = (publishedAt, gameVersions, loaders) => ({ publishedAt, gameVersions, loaders, versionName: publishedAt });
  const entry = {
    latest: null,
    history: [r('2026-03-01', ['1.21'], ['neoforge']), r('2026-02-01', ['1.21'], ['fabric']), r('2026-01-01', ['1.20.1'], ['forge'])],
    compat: ['1.19.2|forge'],
  };
  assert.equal(releaseForVersion(entry, '1.21', 'fabric').versionName, '2026-02-01');
  assert.equal(releaseForVersion(entry, '', 'forge').versionName, '2026-01-01');
  assert.equal(supports(entry, '1.19.2', 'forge'), true); // known from older releases
  assert.equal(supports(entry, '1.19.2', 'fabric'), false);
  assert.ok(collectVersions([entry]).includes('1.19.2'));
  assert.equal(releasesSince(entry, '2026-01-15'), 2);
  assert.equal(releasesSince(entry, null), 0);
  const installed = { publishedAt: '2026-01-15', gameVersions: ['1.21'], loaders: ['fabric'] };
  assert.equal(availableUpdate({ ...entry, installed }).versionName, '2026-02-01');
  assert.equal(availableUpdate({ ...entry, installed: { ...installed, publishedAt: '2026-02-01' } }), null);
  assert.equal(availableUpdate(entry), null);
});

test('CurseForge changelog is plain text and releases carry loaders and requirements', async () => {
  const f = async () => ok({ data: '<p>Fixed <b>bugs</b></p>' });
  assert.equal(await cf.getChangelog('1', '2', 'k', f), 'Fixed bugs');
  const info = await cf.getInfo('1', 'k', async () => ok({ data: { latestFiles: [{
    id: 7, fileDate: '2026-01-01T00:00:00Z', gameVersions: ['1.21', 'NeoForge'], dependencies: [{ modId: 5, relationType: 3 }, { modId: 6, relationType: 2 }],
  }] } }));
  assert.equal(info.latest.id, '7');
  assert.deepEqual(info.latest.loaders, ['neoforge']);
  assert.deepEqual(info.latest.requires, ['5']);
  assert.deepEqual(info.compat, ['1.21|neoforge']);
});

test('Modrinth lookupHashes sends a POST with the hashes', async () => {
  let seen;
  await modrinth.lookupHashes(['h1'], async (url, init) => { seen = { url, init }; return ok({}); });
  assert.ok(seen.url.endsWith('/v2/version_files'));
  assert.equal(seen.init.method, 'POST');
  assert.deepEqual(JSON.parse(seen.init.body), { hashes: ['h1'], algorithm: 'sha1' });
  assert.ok(seen.init.headers['User-Agent']);
});
