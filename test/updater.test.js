'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { fingerprint } = require('../src/main/fingerprint');
const { installUpdate } = require('../src/main/updater');
const { availableUpdate, shortVersion } = require('../src/shared/insights');
const { hashJars } = require('../src/main/modsFolder');
const cf = require('../src/main/sources/curseforge');
const modrinth = require('../src/main/sources/modrinth');
const { createStore } = require('../src/main/store');
const { createHandlers } = require('../src/main/handlers');

const sha1 = (buf) => crypto.createHash('sha1').update(buf).digest('hex');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mut-upd-'));
const json = (body) => ({ ok: true, status: 200, json: async () => body });
const bytes = (buf) => ({ ok: true, status: 200, arrayBuffer: async () => buf });

// Textbook MurmurHash2, written independently of the module under test.
function murmur2(data, seed) {
  const m = 0x5bd1e995;
  let h = (seed ^ data.length) >>> 0;
  let i = 0;
  for (; i + 4 <= data.length; i += 4) {
    let k = data.readUInt32LE(i);
    k = Math.imul(k, m) >>> 0;
    k = (k ^ (k >>> 24)) >>> 0;
    k = Math.imul(k, m) >>> 0;
    h = (Math.imul(h, m) ^ k) >>> 0;
  }
  const rest = data.length - i;
  if (rest === 3) h ^= data[i + 2] << 16;
  if (rest >= 2) h ^= data[i + 1] << 8;
  if (rest >= 1) h = Math.imul(h ^ data[i], m) >>> 0;
  h = (h ^ (h >>> 13)) >>> 0;
  h = Math.imul(h, m) >>> 0;
  return (h ^ (h >>> 15)) >>> 0;
}

test('fingerprint is MurmurHash2 (seed 1) of the bytes without tab, LF, CR and space', () => {
  for (const text of ['', 'a', 'ab', 'abc', 'abcd', 'abcdefghij', 'ÿþ\u0000zzzzz']) {
    const clean = Buffer.from(text, 'latin1');
    assert.equal(fingerprint(clean), murmur2(clean, 1), text);
  }
  assert.equal(fingerprint(Buffer.from(' a\tb\r\nc d ')), fingerprint(Buffer.from('abcd')));
});

test('hashJars returns the CurseForge fingerprint next to the SHA-1', async () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'a.jar'), 'hello world');
  fs.writeFileSync(path.join(dir, 'a.jar.old'), 'x');
  const out = await hashJars(dir);
  assert.deepEqual(out, [{ file: 'a.jar', sha1: sha1('hello world'), fingerprint: fingerprint(Buffer.from('hello world')) }]);
});

const NEW = Buffer.from('new jar');
const download = (extra) => ({ url: 'https://cdn.modrinth.com/data/x/new.jar', fileName: 'new.jar', sha1: sha1(NEW), ...extra });

function modsDir() {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'old.jar'), 'old jar');
  return dir;
}

test('installUpdate writes the new jar and keeps the old one as .old', async () => {
  const dir = modsDir();
  await installUpdate({ dir, oldFile: 'old.jar', download: download(), fetchFn: async () => bytes(NEW) });
  assert.deepEqual(fs.readdirSync(dir).sort(), ['new.jar', 'old.jar.old']);
  assert.equal(fs.readFileSync(path.join(dir, 'old.jar.old'), 'utf8'), 'old jar');
});

test('installUpdate never overwrites an earlier backup', async () => {
  const dir = modsDir();
  fs.writeFileSync(path.join(dir, 'old.jar.old'), 'older');
  await installUpdate({ dir, oldFile: 'old.jar', download: download({ fileName: 'old.jar' }), fetchFn: async () => bytes(NEW) });
  assert.equal(fs.readFileSync(path.join(dir, 'old.jar.old'), 'utf8'), 'older');
  assert.equal(fs.readFileSync(path.join(dir, 'old.jar.old2'), 'utf8'), 'old jar');
  assert.equal(fs.readFileSync(path.join(dir, 'old.jar'), 'utf8'), 'new jar');
});

test('installUpdate refuses bad input and leaves the folder untouched', async () => {
  const cases = [
    [{ download: download({ sha1: sha1('other') }) }, 'BAD_HASH'],
    [{ download: download({ sha1: null }) }, 'NO_DOWNLOAD'],
    [{ download: download({ url: null }) }, 'NO_DOWNLOAD'],
    [{ download: download({ url: 'https://evil.example/new.jar' }) }, 'NO_DOWNLOAD'],
    [{ download: download({ url: 'http://cdn.modrinth.com/new.jar' }) }, 'NO_DOWNLOAD'],
    [{ download: download({ fileName: '..\\new.jar' }) }, 'NO_DOWNLOAD'],
    [{ download: download({ fileName: 'new.exe' }) }, 'NO_DOWNLOAD'],
    [{ oldFile: 'gone.jar' }, 'FILE_MISSING'],
    [{ oldFile: '../old.jar' }, 'FILE_MISSING'],
  ];
  for (const [extra, code] of cases) {
    const dir = modsDir();
    await assert.rejects(
      installUpdate({ dir, oldFile: 'old.jar', download: download(), fetchFn: async () => bytes(NEW), ...extra }),
      { code },
    );
    assert.deepEqual(fs.readdirSync(dir), ['old.jar']);
  }
});

test('installUpdate does not replace a different mod that already has the new name', async () => {
  const dir = modsDir();
  fs.writeFileSync(path.join(dir, 'new.jar'), 'someone else');
  await assert.rejects(
    installUpdate({ dir, oldFile: 'old.jar', download: download(), fetchFn: async () => bytes(NEW) }),
    { code: 'FILE_EXISTS' },
  );
  assert.equal(fs.readFileSync(path.join(dir, 'new.jar'), 'utf8'), 'someone else');
});

test('availableUpdate does not offer a less stable channel than the installed file', () => {
  const release = (channel, publishedAt) => ({ channel, publishedAt, gameVersions: ['1.21'], loaders: ['fabric'] });
  const history = [release('alpha', '2026-03-01'), release('beta', '2026-02-01')];
  const installed = (channel) => ({ channel, publishedAt: '2026-01-01', gameVersions: ['1.21'], loaders: ['fabric'] });
  assert.equal(availableUpdate({ history, installed: installed('release') }), null);
  assert.equal(availableUpdate({ history, installed: installed('beta') }).channel, 'beta');
  assert.equal(availableUpdate({ history, installed: installed('alpha') }).channel, 'alpha');
});

test('shortVersion drops file noise and trims very long names in the middle', () => {
  assert.equal(shortVersion('OSJC-V1.5'), 'OSJC-V1.5');
  assert.equal(shortVersion('pack-2.0.zip'), 'pack-2.0');
  const long = shortVersion('Forge1.21.8_minecraftdestined_total_29_mod_20261207_1437_projectid-1796302.zip');
  assert.ok(long.length <= 36, long);
  assert.ok(long.startsWith('Forge1.21.8'), long);
  assert.ok(long.includes('…'), long);
  assert.ok(!long.includes('projectid'), long);
});

test('curseforge.matchFingerprints maps exact matches by fingerprint', async () => {
  const calls = [];
  const found = await cf.matchFingerprints([111, 222], 'k', async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    return json({ data: { exactMatches: [{ id: 5, file: { id: 9, modId: 5, fileFingerprint: 111, fileName: 'm.jar', fileDate: '2026-01-01T00:00:00Z', releaseType: 2, gameVersions: ['1.21', 'Fabric'] } }] } });
  });
  assert.ok(calls[0].url.endsWith('/v1/fingerprints/432'));
  assert.deepEqual(calls[0].body, { fingerprints: [111, 222] });
  assert.deepEqual([...found.keys()], [111]);
  assert.deepEqual(found.get(111), {
    projectId: '5', versionName: 'm.jar', publishedAt: '2026-01-01T00:00:00Z', gameVersions: ['1.21'], loaders: ['fabric'], channel: 'beta',
  });
});

test('getDownload: both sources give url, file name and SHA-1', async () => {
  const m = await modrinth.getDownload('v1', async () => json({ files: [{ url: 'u0', filename: 's.jar', primary: false, hashes: { sha1: 'a' } }, { url: 'u1', filename: 'm.jar', primary: true, hashes: { sha1: 'b' } }] }));
  assert.deepEqual(m, { url: 'u1', fileName: 'm.jar', sha1: 'b' });
  const c = await cf.getDownload('5', '9', 'k', async () => json({ data: { downloadUrl: null, fileName: 'm.jar', hashes: [{ algo: 2, value: 'md5' }, { algo: 1, value: 'sha' }] } }));
  assert.deepEqual(c, { url: null, fileName: 'm.jar', sha1: 'sha' });
});

test('mods folder import remembers the file, falls back to CurseForge, and the update installs', async () => {
  const dir = modsDir();
  fs.writeFileSync(path.join(dir, 'cf.jar'), 'cf mod');
  const files = await hashJars(dir);
  const old = files.find((f) => f.file === 'old.jar');
  const other = files.find((f) => f.file === 'cf.jar');
  const version = (id, number, date, extra) => ({ id, project_id: 'P', version_number: number, date_published: date, version_type: 'release', game_versions: ['1.21'], loaders: ['fabric'], ...extra });
  const newFile = { files: [{ url: 'https://cdn.modrinth.com/data/P/new.jar', filename: 'new.jar', primary: true, hashes: { sha1: sha1(NEW) } }] };
  const fetchFn = async (url) => {
    if (url.endsWith('/version_files')) return json({ [old.sha1]: version('v1', '1.0', '2026-01-01T00:00:00Z') });
    if (url.includes('/v2/projects?')) return json([{ id: 'P', title: 'Mod P', project_type: 'mod' }]);
    if (url.endsWith('/project/P/version')) return json([version('v2', '2.0', '2026-02-01T00:00:00Z')]);
    if (url.endsWith('/version/v2')) return json(newFile);
    if (url.startsWith('https://cdn.modrinth.com/')) return bytes(NEW);
    if (url.endsWith('/v1/fingerprints/432')) return json({ data: { exactMatches: [{ file: { modId: 7, fileFingerprint: other.fingerprint, fileName: 'cf.jar', fileDate: '2026-01-01T00:00:00Z', gameVersions: ['1.21'] } }] } });
    if (url.endsWith('/v1/mods')) return json({ data: [{ id: 7, name: 'CF Mod', classId: 6 }] });
    if (url.endsWith('/v1/mods/7')) return json({ data: { latestFiles: [] } });
    return json({});
  };
  const store = createStore(path.join(tmp(), 'd.json'));
  const handlers = createHandlers({ store, fetchFn, downloadFetch: fetchFn, now: () => new Date('2026-12-07T00:00:00Z') });
  await handlers.saveSettings({ curseforgeApiKey: 'k' });

  const res = await handlers.importMods(files, dir);
  assert.equal(res.found, 2);
  assert.deepEqual(res.unknown, []);
  const entry = res.data.entries.find((e) => e.projectId === 'P');
  assert.equal(entry.installed.file, 'old.jar');
  assert.equal(entry.installed.dir, dir);
  assert.equal(res.data.entries.find((e) => e.projectId === '7').installed.file, 'cf.jar');

  const done = await handlers.installUpdate(entry.id);
  assert.equal(done.file, 'new.jar');
  assert.equal(done.data.entries.find((e) => e.id === entry.id).installed.versionName, '2.0');
  assert.equal(availableUpdate(done.data.entries.find((e) => e.id === entry.id)), null);
  assert.deepEqual(fs.readdirSync(dir).sort(), ['cf.jar', 'new.jar', 'old.jar.old']);
});

test('history also keeps the newest stable build of each version that the cap would drop', async () => {
  const v = (n, channel, game) => ({ id: `v${n}`, version_number: `${n}`, version_type: channel, game_versions: [game], loaders: ['fabric'], date_published: new Date(Date.UTC(2026, 0, 1) + n * 60000).toISOString() });
  const versions = [v(1, 'release', '1.21'), v(2, 'release', '1.21')];
  for (let n = 10; n < 70; n += 1) versions.push(v(n, 'beta', '1.21'));
  const info = await modrinth.getInfo('P', async (url) => json(url.endsWith('/version') ? versions : {}));
  assert.equal(info.history.length, 51);
  assert.equal(info.history[50].versionName, '2');
  const installed = { channel: 'release', publishedAt: versions[0].date_published, gameVersions: ['1.21'], loaders: ['fabric'] };
  assert.equal(availableUpdate({ history: info.history, installed }).versionName, '2');
});
