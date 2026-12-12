'use strict';

// Hangar (PaperMC's plugin site). No key. Server plugins, listed under Minecraft.
const { getJson, httpsOrNull, count, checked, release, person, each } = require('./http');

const API = 'https://hangar.papermc.io/api/v1';
const ORDER = { relevance: '-downloads', downloads: '-downloads', popular: '-stars', updated: '-updated' };
const SLUG = /^[\w.-]{1,64}$/;

const list = async (params, fetchFn) => {
  const body = await getJson(`${API}/projects?${new URLSearchParams(params)}`, fetchFn);
  return (body && body.result) || [];
};

const slug = (id) => {
  const text = checked(id, SLUG);
  return text === '.' || text === '..' ? checked('', SLUG) : text;
};

const project = (id, fetchFn) => getJson(`${API}/projects/${slug(id)}`, fetchFn);
const pageOf = (p) => `https://hangar.papermc.io/${p.namespace.owner}/${p.namespace.slug}`;

const toResult = (p) => ({
  source: 'hangar',
  projectId: p.namespace.slug,
  name: p.name,
  kind: 'mod',
  summary: String(p.description || '').slice(0, 200),
  iconUrl: httpsOrNull(p.avatarUrl),
  downloads: count(p.stats && p.stats.downloads),
});

async function search(query, kind, game, settings, fetchFn, sort, offset, limit) {
  const text = String(query || '').trim();
  if (kind === 'modpack' || (text === '' && sort === 'relevance')) return [];
  const params = { limit: String(Math.min(limit, 25)), offset: String(offset), sort: ORDER[sort] || ORDER.relevance };
  if (text) params.q = text;
  return (await list(params, fetchFn)).map(toResult);
}

async function getInfo(id, settings, fetchFn) {
  const p = await project(id, fetchFn);
  const body = await getJson(`${API}/projects/${slug(id)}/versions?limit=20&offset=0`, fetchFn);
  const history = ((body && body.result) || []).map((v) => {
    const platforms = v.platformDependencies || {};
    return release({
      id: String(v.name),
      versionName: String(v.name),
      publishedAt: v.createdAt,
      gameVersions: platforms.PAPER || platforms[Object.keys(platforms)[0]] || [],
      loaders: Object.keys(platforms).map((x) => x.toLowerCase()),
      channel: v.channel && v.channel.name !== 'Release' ? 'beta' : 'release',
    });
  });
  const stats = p.stats ? { downloads: p.stats.downloads, likes: p.stats.stars } : null;
  return { latest: history[0] || null, history, compat: [], stats, url: pageOf(p) };
}

// A version's description is its change notes.
async function getChangelog(id, version, settings, fetchFn) {
  const name = encodeURIComponent(checked(version, /^(?!\.\.?$)[\w .+()-]{1,64}$/));
  const body = await getJson(`${API}/projects/${slug(id)}/versions/${name}`, fetchFn);
  return String((body && body.description) || '');
}

const getProjects = (ids, settings, fetchFn) => each(ids, async (id) => toResult(await project(id, fetchFn)));

async function getAuthors(id, settings, fetchFn) {
  const p = await project(id, fetchFn);
  return [person('hangar', p.namespace.owner, p.namespace.owner, null)];
}

async function findAuthors(query, game, settings, fetchFn) {
  const name = String(query || '').trim();
  if (!SLUG.test(name) || name.startsWith('.')) return [];
  try {
    const user = await getJson(`${API}/users/${name}`, fetchFn);
    return user && user.name ? [person('hangar', user.name, user.name, user.avatarUrl)] : [];
  } catch (err) {
    if (err.code === 'NOT_FOUND') return [];
    throw err;
  }
}

async function getAuthorProjects(owner, game, settings, fetchFn, limit) {
  const found = await list({ owner: slug(owner), limit: String(Math.min(limit, 25)), offset: '0', sort: '-updated' }, fetchFn);
  return found.map((p) => ({
    projectId: p.namespace.slug, name: p.name, kind: 'mod', iconUrl: httpsOrNull(p.avatarUrl),
    downloads: count(p.stats && p.stats.downloads), url: pageOf(p), updatedAt: p.lastUpdated, createdAt: p.createdAt,
  }));
}

module.exports = { search, getInfo, getChangelog, getProjects, getAuthors, findAuthors, getAuthorProjects };
