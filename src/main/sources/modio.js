'use strict';

// mod.io. Needs a free API key; the key's page on mod.io also names the address to use.
const { getJson, httpsOrNull, count, checked, release, person, each } = require('./http');
const { makeError } = require('./errors');

const DEFAULT_API = 'https://api.mod.io/v1';
const PATH = /^https:\/\/(?:api\.mod\.io|[a-z]-\d{1,12}\.modapi\.io)\/v1$/;
const ORDER = { relevance: '-downloads_total', downloads: '-downloads_total', popular: '-subscribers_total', updated: '-date_updated' };
const PROJECT = /^\d{1,10}\/\d{1,10}$/;
const ID = /^\d{1,12}$/;
const HISTORY = 20;

async function ask(path, params, settings, fetchFn) {
  const key = String((settings && settings.modioApiKey) || '').trim();
  if (!key) throw makeError('NO_MODIO_KEY');
  const own = String((settings && settings.modioApiPath) || '').trim().replace(/\/+$/, '');
  const base = PATH.test(own) ? own : DEFAULT_API;
  return getJson(`${base}/${path}?${new URLSearchParams({ ...params, api_key: key })}`, fetchFn, { headers: { Accept: 'application/json' } });
}

const at = (seconds) => (Number.isFinite(seconds) && seconds > 0 ? new Date(seconds * 1000).toISOString() : '');
const icon = (m) => httpsOrNull(m.logo && m.logo.thumb_320x180);

const modPath = (projectId) => {
  const [game, mod] = checked(projectId, PROJECT).split('/');
  return `games/${game}/mods/${mod}`;
};

const toResult = (m) => ({
  source: 'modio',
  projectId: `${m.game_id}/${m.id}`,
  name: m.name,
  kind: 'mod',
  summary: String(m.summary || '').slice(0, 200),
  iconUrl: icon(m),
  downloads: count(m.stats && m.stats.downloads_total),
});

const listMods = async (gameId, params, settings, fetchFn) => {
  const body = await ask(`games/${checked(gameId, ID)}/mods`, params, settings, fetchFn);
  return (body && body.data) || [];
};

async function search(query, kind, game, settings, fetchFn, sort, offset, limit) {
  const text = String(query || '').trim();
  if (kind === 'modpack' || (text === '' && sort === 'relevance')) return [];
  const params = { _sort: ORDER[sort] || ORDER.relevance, _limit: String(limit), _offset: String(offset) };
  if (text) params._q = text;
  return (await listMods(game.modioId, params, settings, fetchFn)).map(toResult);
}

async function getInfo(projectId, settings, fetchFn) {
  const mod = await ask(modPath(projectId), {}, settings, fetchFn);
  const files = await ask(`${modPath(projectId)}/files`, { _sort: '-date_added', _limit: String(HISTORY) }, settings, fetchFn);
  const history = ((files && files.data) || [])
    .sort((a, b) => b.date_added - a.date_added)
    .map((f) => release({ id: String(f.id), versionName: String(f.version || f.filename || f.id), publishedAt: at(f.date_added) }));
  const stats = mod.stats ? { downloads: mod.stats.downloads_total, followers: mod.stats.subscribers_total } : null;
  return { latest: history[0] || null, history, compat: [], stats, url: httpsOrNull(mod.profile_url) };
}

async function getChangelog(projectId, fileId, settings, fetchFn) {
  const file = await ask(`${modPath(projectId)}/files/${checked(fileId, ID)}`, {}, settings, fetchFn);
  return String((file && file.changelog) || '');
}

const getProjects = (ids, settings, fetchFn) => each(ids, async (id) => toResult(await ask(modPath(id), {}, settings, fetchFn)));

const personOf = (user) => person('modio', user.id, user.username, user.avatar && user.avatar.thumb_50x50);

async function getAuthors(projectId, settings, fetchFn) {
  const mod = await ask(modPath(projectId), {}, settings, fetchFn);
  return mod.submitted_by ? [personOf(mod.submitted_by)] : [];
}

// There is no people search; an exact name on one of this game's mods finds its owner.
async function findAuthors(query, game, settings, fetchFn) {
  const name = String(query || '').trim();
  if (!name) return [];
  const [mod] = await listMods(game.modioId, { submitted_by_display_name: name, _limit: '1' }, settings, fetchFn);
  return mod && mod.submitted_by ? [personOf(mod.submitted_by)] : [];
}

async function getAuthorProjects(userId, game, settings, fetchFn, limit) {
  const params = { submitted_by: checked(userId, ID), _sort: '-date_updated', _limit: String(limit) };
  return (await listMods(game.modioId, params, settings, fetchFn)).map((m) => ({
    projectId: `${m.game_id}/${m.id}`, name: m.name, kind: 'mod', iconUrl: icon(m), downloads: count(m.stats && m.stats.downloads_total),
    url: httpsOrNull(m.profile_url), updatedAt: at(m.date_updated), createdAt: at(m.date_added),
  }));
}

/** Games by part of their name. */
async function findGames(name, settings, fetchFn) {
  const body = await ask('games', { 'name-lk': `*${name}*`, _limit: '10' }, settings, fetchFn);
  return (body && body.data) || [];
}

module.exports = { search, getInfo, getChangelog, getProjects, getAuthors, findAuthors, getAuthorProjects, findGames };
