'use strict';

const FORMAT = 'mod-update-tracker/list';
const MAX_ITEMS = 1000;
const { allGames, sourcesOf } = require('../shared/games');

/**
 * Serialise a list for sharing or backup. Settings (and the API key) are never included.
 * @param {string} name
 * @param {import('./tracker').TrackedEntry[]} entries
 * @param {string} [game]
 * @returns {string}
 */
function serializeList(name, entries, game = 'minecraft') {
  const items = entries.map((e) => ({
    source: e.source,
    projectId: e.projectId,
    name: e.name,
    kind: e.kind,
    note: e.note || '',
  }));
  return JSON.stringify({ format: FORMAT, version: 1, game, name, items }, null, 2);
}

/**
 * Parse a shared list. Returns null when the text is not such a file; bad items are dropped.
 * @param {string} text
 * @returns {{name: string, game: string, items: object[]}|null}
 */
function parseList(text, added) {
  let doc;
  try {
    doc = JSON.parse(String(text).replace(/^\uFEFF/, ''));
  } catch (err) {
    return null;
  }
  if (!doc || doc.format !== FORMAT || !Array.isArray(doc.items)) return null;
  // Files from before games are Minecraft's; a game that is not there cannot be imported into.
  const game = allGames(added).find((g) => g.id === (doc.game || 'minecraft'));
  if (!game) return { name: '', game: String(doc.game), items: [] };
  const items = [];
  for (const it of doc.items.slice(0, MAX_ITEMS)) {
    if (!it || !sourcesOf(game).includes(it.source)) continue;
    const projectId = typeof it.projectId === 'string' ? it.projectId.trim() : '';
    const name = typeof it.name === 'string' ? it.name.trim() : '';
    if (!projectId || !name) continue;
    items.push({
      source: it.source,
      projectId,
      name,
      kind: it.kind === 'modpack' ? 'modpack' : 'mod',
      note: typeof it.note === 'string' ? it.note.slice(0, 1000) : '',
    });
  }
  return { name: typeof doc.name === 'string' ? doc.name : '', game: game.id, items };
}

module.exports = { serializeList, parseList };
