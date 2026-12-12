'use strict';

// SpigotMC resources through the Spiget API. No key. Server plugins, listed under Minecraft.
const { getJson, count, checked, release, person, each } = require('./http');

const API = 'https://api.spiget.org/v2';
const ORDER = { relevance: '-downloads', downloads: '-downloads', popular: '-likes', updated: '-updateDate' };
const ID = /^\d{1,10}$/;
const DAY = 86400;

const at = (seconds) => (Number.isFinite(seconds) ? new Date(seconds * 1000).toISOString() : '');
const icon = (r) => (r.icon && r.icon.url ? `https://www.spigotmc.org/${r.icon.url}` : null);
const page = (id) => `https://www.spigotmc.org/resources/${id}/`;
const one = (id, fetchFn) => getJson(`${API}/resources/${checked(id, ID)}`, fetchFn);

// Spiget answers 404 when nothing matches.
async function listOrNone(path, fetchFn) {
  try {
    const list = await getJson(`${API}/${path}`, fetchFn);
    return Array.isArray(list) ? list : [];
  } catch (err) {
    if (err.code === 'NOT_FOUND') return [];
    throw err;
  }
}

const toResult = (r) => ({
  source: 'spiget',
  projectId: String(r.id),
  name: r.name,
  kind: 'mod',
  summary: String(r.tag || '').slice(0, 200),
  iconUrl: icon(r),
  downloads: count(r.downloads),
});

async function search(query, kind, game, settings, fetchFn, sort, offset, limit) {
  const text = String(query || '').trim();
  if (kind === 'modpack' || (text === '' && sort === 'relevance')) return [];
  const params = new URLSearchParams({
    size: String(limit), page: String(Math.floor(offset / limit) + 1), sort: ORDER[sort] || ORDER.relevance,
  });
  const path = text ? `search/resources/${encodeURIComponent(text)}?field=name&${params}` : `resources?${params}`;
  return (await listOrNone(path, fetchFn)).map(toResult);
}

// The list of posts can lag behind the newest one, so that one is asked for by itself too.
async function posts(id, fetchFn) {
  const list = await listOrNone(`resources/${checked(id, ID)}/updates?size=20&sort=-date`, fetchFn);
  try {
    const latest = await getJson(`${API}/resources/${checked(id, ID)}/updates/latest`, fetchFn);
    return latest && Number.isFinite(latest.date) ? [latest, ...list] : list;
  } catch (err) {
    if (err.code === 'NOT_FOUND') return list;
    throw err;
  }
}

const nearest = (list, seconds) => {
  const hit = list
    .map((u) => ({ u, gap: Math.abs(u.date - seconds) }))
    .sort((a, b) => a.gap - b.gap)[0];
  return hit && hit.gap <= DAY ? hit.u : null;
};

async function getInfo(id, settings, fetchFn) {
  const r = await one(id, fetchFn);
  const list = await listOrNone(`resources/${checked(id, ID)}/versions?size=20&sort=-releaseDate`, fetchFn);
  const history = list.map((v, i) => release({
    id: String(v.id),
    versionName: String(v.name),
    publishedAt: at(v.releaseDate),
    // The site lists tested versions for the resource, so only the newest release gets them.
    gameVersions: i === 0 && Array.isArray(r.testedVersions) ? r.testedVersions : [],
  }));
  // A download hosted elsewhere is only named "LATEST"; its post's title says which one it is.
  if (history[0] && history[0].versionName === 'LATEST') {
    const post = nearest(await posts(id, fetchFn), list[0].releaseDate);
    if (post && post.title) history[0] = { ...history[0], versionName: String(post.title).slice(0, 60) };
  }
  return { latest: history[0] || null, history, compat: [], stats: { downloads: r.downloads, likes: r.likes }, url: page(r.id) };
}

// Updates and versions are numbered apart; the post nearest a version's date is its notes.
async function getChangelog(id, versionId, settings, fetchFn) {
  const version = await getJson(`${API}/resources/${checked(id, ID)}/versions/${checked(versionId, ID)}`, fetchFn);
  const post = nearest(await posts(id, fetchFn), version.releaseDate);
  if (!post) return '';
  const html = Buffer.from(String(post.description || ''), 'base64').toString('utf8');
  return `${post.title || ''}\n\n${html}`;
}

const getProjects = (ids, settings, fetchFn) => each(ids, async (id) => toResult(await one(id, fetchFn)));

async function getAuthors(id, settings, fetchFn) {
  const r = await one(id, fetchFn);
  const author = await getJson(`${API}/authors/${checked(r.author && r.author.id, ID)}`, fetchFn);
  return [person('spiget', author.id, author.name, author.icon && author.icon.url)];
}

async function findAuthors(query, game, settings, fetchFn) {
  const name = String(query || '').trim();
  if (!name) return [];
  const list = await listOrNone(`search/authors/${encodeURIComponent(name)}?field=name&size=10`, fetchFn);
  return list.map((a) => person('spiget', a.id, a.name, a.icon && a.icon.url));
}

async function getAuthorProjects(authorId, game, settings, fetchFn, limit) {
  const list = await listOrNone(`authors/${checked(authorId, ID)}/resources?size=${limit}&sort=-updateDate`, fetchFn);
  return list.map((r) => ({
    projectId: String(r.id), name: r.name, kind: 'mod', iconUrl: icon(r), downloads: count(r.downloads),
    url: page(r.id), updatedAt: at(r.updateDate), createdAt: at(r.releaseDate),
  }));
}

module.exports = { search, getInfo, getChangelog, getProjects, getAuthors, findAuthors, getAuthorProjects };
