'use strict';

// Nexus Mods, through its GraphQL API, which answers reads without a key.
const { getJson, httpsOrNull, count, checked, release, person, each } = require('./http');
const { makeError } = require('./errors');

const API = 'https://api.nexusmods.com/v2/graphql';
const SITE = 'https://www.nexusmods.com';
const ORDER = { relevance: 'downloads', downloads: 'downloads', popular: 'endorsements', updated: 'updatedAt' };
const DOMAIN = /^[a-z0-9]{1,50}$/;
const PROJECT = /^[a-z0-9]{1,50}\/\d{1,10}$/;
const ID = /^\d{1,12}$/;
const HISTORY = 20;
const HIDDEN = new Set(['OPTIONAL', 'MISCELLANEOUS', 'REMOVED']);
const FIELDS = 'modId name summary updatedAt createdAt downloads endorsements thumbnailUrl uploader { memberId name } game { domainName }';

async function ask(query, variables, fetchFn) {
  const body = await getJson(API, fetchFn, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ query, variables }),
  });
  if (!body || !body.data || (body.errors && body.errors.length)) throw makeError('UNKNOWN', 'Nexus query failed');
  return body.data;
}

const filterBy = (value, op = 'EQUALS') => [{ value: String(value), op }];

async function list(filter, sort, offset, limit, fetchFn) {
  const data = await ask(
    `query($filter: ModsFilter, $sort: [ModsSort!], $offset: Int, $count: Int) { mods(filter: $filter, sort: $sort, offset: $offset, count: $count) { nodes { ${FIELDS} } } }`,
    { filter: { ...filter, adultContent: [{ value: false, op: 'EQUALS' }] }, sort: [{ [sort]: { direction: 'DESC' } }], offset, count: limit },
    fetchFn,
  );
  return (data.mods && data.mods.nodes) || [];
}

const idOf = (m) => `${m.game.domainName}/${m.modId}`;
const page = (id) => `${SITE}/${id.replace('/', '/mods/')}`;

const toResult = (m) => ({
  source: 'nexus',
  projectId: idOf(m),
  name: m.name,
  kind: 'mod',
  summary: String(m.summary || '').slice(0, 200),
  iconUrl: httpsOrNull(m.thumbnailUrl),
  downloads: count(m.downloads),
});

/** "domain/id" from a pasted mod page. */
function parseLink(text) {
  const link = String(text || '').trim().match(/^(?:https?:\/\/)?(?:www\.)?nexusmods\.com\/(?:games\/)?([a-z0-9]+)\/mods\/(\d+)/i);
  return link ? `${link[1].toLowerCase()}/${link[2]}` : null;
}

const gameIds = new Map();

async function gameId(domain, fetchFn) {
  if (!gameIds.has(domain)) {
    const data = await ask('query($domain: String) { game(domainName: $domain) { id } }', { domain }, fetchFn);
    if (!data.game) throw makeError('NOT_FOUND');
    gameIds.set(domain, String(data.game.id));
  }
  return gameIds.get(domain);
}

async function one(projectId, fetchFn, withFiles) {
  const [domain, modId] = checked(projectId, PROJECT).split('/');
  const ids = { mod: modId, game: await gameId(domain, fetchFn) };
  const files = withFiles ? ' modFiles(modId: $mod, gameId: $game) { fileId version date category changelogText }' : '';
  const data = await ask(`query($mod: ID!, $game: ID!) { mod(modId: $mod, gameId: $game) { ${FIELDS} }${files} }`, ids, fetchFn);
  if (!data.mod) throw makeError('NOT_FOUND');
  return data;
}

async function search(query, kind, game, settings, fetchFn, sort, offset, limit) {
  const text = String(query || '').trim();
  const linked = parseLink(text);
  if (linked) {
    if (linked.split('/')[0] !== game.nexusDomain) throw makeError('WRONG_GAME');
    return offset ? [] : [toResult((await one(linked, fetchFn)).mod)];
  }
  if (kind === 'modpack' || (text === '' && sort === 'relevance')) return [];
  const filter = { gameDomainName: filterBy(game.nexusDomain) };
  if (text) filter.name = filterBy(text, 'WILDCARD');
  return (await list(filter, ORDER[sort] || ORDER.relevance, offset, limit, fetchFn)).map(toResult);
}

// Main files by version, newest first; extras offered beside them are not releases.
function releases(files) {
  const seen = new Set();
  return (files || [])
    .filter((f) => !HIDDEN.has(f.category) && f.version && Number.isFinite(f.date))
    .sort((a, b) => b.date - a.date)
    .filter((f) => !seen.has(f.version) && seen.add(f.version))
    .slice(0, HISTORY)
    .map((f) => release({ id: String(f.fileId), versionName: String(f.version), publishedAt: new Date(f.date * 1000).toISOString() }));
}

async function getInfo(projectId, settings, fetchFn) {
  const { mod, modFiles } = await one(projectId, fetchFn, true);
  const history = releases(modFiles);
  return { latest: history[0] || null, history, compat: [], stats: { downloads: mod.downloads, likes: mod.endorsements }, url: page(projectId) };
}

async function getChangelog(projectId, fileId, settings, fetchFn) {
  const { modFiles } = await one(projectId, fetchFn, true);
  const file = (modFiles || []).find((f) => String(f.fileId) === String(fileId));
  return ((file && file.changelogText) || []).join('\n');
}

const getProjects = (ids, settings, fetchFn) => each(ids, async (id) => toResult((await one(id, fetchFn)).mod));

async function getAuthors(projectId, settings, fetchFn) {
  const { uploader } = (await one(projectId, fetchFn)).mod;
  return uploader ? [person('nexus', uploader.memberId, uploader.name, null)] : [];
}

async function findAuthors(query, game, settings, fetchFn) {
  const name = String(query || '').trim();
  if (!name) return [];
  let user = null;
  try {
    user = (await ask('query($name: String!) { userByName(name: $name) { memberId name avatar } }', { name }, fetchFn)).userByName;
  } catch (err) {
    if (err.code !== 'UNKNOWN') throw err; // an unknown name is reported as a query error
  }
  return user ? [person('nexus', user.memberId, user.name, user.avatar)] : [];
}

async function getAuthorProjects(memberId, game, settings, fetchFn, limit) {
  const filter = { uploaderId: filterBy(checked(memberId, ID)), gameDomainName: filterBy(checked(game.nexusDomain, DOMAIN)) };
  return (await list(filter, 'updatedAt', 0, limit, fetchFn)).map((m) => ({
    projectId: idOf(m), name: m.name, kind: 'mod', iconUrl: httpsOrNull(m.thumbnailUrl), downloads: count(m.downloads),
    url: page(idOf(m)), updatedAt: m.updatedAt, createdAt: m.createdAt,
  }));
}

/** Games by part of their name. */
async function findGames(name, fetchFn) {
  const data = await ask(
    'query($filter: GamesSearchFilter) { games(filter: $filter, count: 10) { nodes { domainName name } } }',
    { filter: { name: filterBy(name, 'WILDCARD') } },
    fetchFn,
  );
  return (data.games && data.games.nodes) || [];
}

module.exports = { parseLink, search, getInfo, getChangelog, getProjects, getAuthors, findAuthors, getAuthorProjects, findGames };
