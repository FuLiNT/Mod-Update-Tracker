'use strict';

const FORMAT = 'mod-update-tracker/list';
const MAX_ITEMS = 1000;
const SOURCES = new Set(['modrinth', 'curseforge']);
const STATUSES = new Set(['none', 'queued', 'filmed']);

/**
 * Serialise a list for sharing or backup. Settings (and the API key) are never included.
 * @param {string} name
 * @param {import('./tracker').TrackedEntry[]} entries
 * @returns {string}
 */
function serializeList(name, entries) {
  const items = entries.map((e) => ({
    source: e.source,
    projectId: e.projectId,
    name: e.name,
    kind: e.kind,
    status: e.status || 'none',
    note: e.note || '',
    filmedAt: e.filmedAt || null,
  }));
  return JSON.stringify({ format: FORMAT, version: 1, name, items }, null, 2);
}

/**
 * Parse a shared list. Returns null when the text is not such a file; bad items are dropped.
 * @param {string} text
 * @returns {{name: string, items: object[]}|null}
 */
function parseList(text) {
  let doc;
  try {
    doc = JSON.parse(String(text).replace(/^\uFEFF/, ''));
  } catch (err) {
    return null;
  }
  if (!doc || doc.format !== FORMAT || !Array.isArray(doc.items)) return null;
  const items = [];
  for (const it of doc.items.slice(0, MAX_ITEMS)) {
    if (!it || !SOURCES.has(it.source)) continue;
    const projectId = typeof it.projectId === 'string' ? it.projectId.trim() : '';
    const name = typeof it.name === 'string' ? it.name.trim() : '';
    if (!projectId || !name) continue;
    items.push({
      source: it.source,
      projectId,
      name,
      kind: it.kind === 'modpack' ? 'modpack' : 'mod',
      status: STATUSES.has(it.status) ? it.status : 'none',
      note: typeof it.note === 'string' ? it.note.slice(0, 1000) : '',
      filmedAt: typeof it.filmedAt === 'string' && !Number.isNaN(Date.parse(it.filmedAt)) ? it.filmedAt : null,
    });
  }
  return { name: typeof doc.name === 'string' ? doc.name : '', items };
}

module.exports = { serializeList, parseList };
