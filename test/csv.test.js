'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { entriesToCsv } = require('../src/main/csv');

const HEADER = 'Name,Type,Source,Last update,Version,Minecraft versions,Channel,Downloads,Status,Note,URL';

test('header only for an empty list, CRLF endings', () => {
  assert.equal(entriesToCsv([]), `${HEADER}\r\n`);
});

test('writes one row per entry', () => {
  const csv = entriesToCsv([{
    name: 'Create', kind: 'mod', source: 'modrinth',
    latest: { publishedAt: '2026-04-21T00:00:00Z', versionName: '6.0.10', gameVersions: ['1.21.1', '1.21'], channel: 'release' },
    stats: { downloads: 1234 }, status: 'queued', note: 'film soon', url: 'https://modrinth.com/project/x',
  }]);
  assert.equal(csv.split('\r\n')[1], 'Create,mod,modrinth,2026-04-21T00:00:00Z,6.0.10,1.21.1 1.21,release,1234,queued,film soon,https://modrinth.com/project/x');
});

test('entries without data produce empty cells', () => {
  const row = entriesToCsv([{ name: 'X', kind: 'modpack', source: 'curseforge', latest: null }]).split('\r\n')[1];
  assert.equal(row, 'X,modpack,curseforge,,,,,,none,,');
});

test('quotes commas, quotes and newlines', () => {
  const row = entriesToCsv([{ name: 'A, "B"', kind: 'mod', source: 'modrinth', latest: null, note: 'l1\nl2' }]);
  assert.ok(row.includes('"A, ""B"""'));
  assert.ok(row.includes('"l1\nl2"'));
});

test('neutralises spreadsheet formulas', () => {
  const row = entriesToCsv([{ name: '=HYPERLINK("x")', kind: 'mod', source: 'modrinth', latest: null, note: '+1' }]).split('\r\n')[1];
  assert.ok(row.startsWith(`"'=HYPERLINK(""x"")"`));
  assert.ok(row.includes(",'+1,"));
});
