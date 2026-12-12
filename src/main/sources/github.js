'use strict';

// GitHub releases: a mod published there, for any game. No key, so few requests an hour.
const { getJson, httpsOrNull, count, dated, checked, release, person, each } = require('./http');
const { makeError } = require('./errors');

const API = 'https://api.github.com';
const ORDER = { downloads: 'stars', popular: 'stars', updated: 'updated' };
const REPO = /^(?!\.\.?\/)[\w.-]{1,100}\/(?!\.\.?$)[\w.-]{1,100}$/;
const OWNER = /^[\w-]{1,39}$/;
const INIT = { headers: { Accept: 'application/vnd.github+json' } };

// GitHub answers 403 once the hour's requests are used up.
async function ask(path, fetchFn) {
  try {
    return await getJson(`${API}/${path}`, fetchFn, INIT);
  } catch (err) {
    if (err.code === 'INVALID_KEY') throw makeError('RATE_LIMITED', err.message);
    throw err;
  }
}

const repoPath = (id) => `repos/${checked(id, REPO)}`;

const toResult = (r) => ({
  source: 'github',
  projectId: r.full_name,
  name: r.name,
  kind: 'mod',
  summary: String(r.description || '').slice(0, 200),
  iconUrl: httpsOrNull(r.owner && r.owner.avatar_url),
  downloads: null,
});

/** "owner/name" from a pasted repository address. */
function parseRepo(text) {
  const link = String(text || '').trim().match(/^(?:https?:\/\/)?(?:www\.)?github\.com\/([\w.-]+)\/([\w.-]+)/i);
  return link ? `${link[1]}/${link[2].replace(/\.git$/, '')}` : null;
}

async function search(query, kind, game, settings, fetchFn, sort, offset, limit) {
  const text = String(query || '').trim();
  if (kind === 'modpack' || !text) return [];
  const linked = parseRepo(text) || (REPO.test(text) ? text : null);
  if (linked) return offset ? [] : [toResult(await ask(repoPath(linked), fetchFn))];
  const params = new URLSearchParams({ q: text, per_page: String(limit), page: String(Math.floor(offset / limit) + 1) });
  if (ORDER[sort]) params.set('sort', ORDER[sort]);
  const body = await ask(`search/repositories?${params}`, fetchFn);
  return ((body && body.items) || []).map(toResult);
}

async function getInfo(id, settings, fetchFn) {
  const list = await ask(`${repoPath(id)}/releases?per_page=20`, fetchFn);
  const out = (Array.isArray(list) ? list : []).filter((r) => r && !r.draft && dated(r.published_at));
  const history = out.map((r) => release({
    id: String(r.id), versionName: String(r.tag_name), publishedAt: r.published_at, channel: r.prerelease ? 'beta' : 'release',
  })).sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt));
  const downloads = out.reduce((sum, r) => sum + (r.assets || []).reduce((n, a) => n + (a.download_count || 0), 0), 0);
  return { latest: history[0] || null, history, compat: [], stats: out.length ? { downloads } : null, url: `https://github.com/${id}` };
}

async function getChangelog(id, releaseId, settings, fetchFn) {
  const body = await ask(`${repoPath(id)}/releases/${checked(releaseId, /^\d{1,12}$/)}`, fetchFn);
  return String((body && body.body) || '');
}

const getProjects = (ids, settings, fetchFn) => each(ids, async (id) => toResult(await ask(repoPath(id), fetchFn)));

async function getAuthors(id) {
  const owner = checked(id, REPO).split('/')[0];
  return [person('github', owner, owner, `https://github.com/${owner}.png?size=64`)];
}

async function findAuthors(query, game, settings, fetchFn) {
  const name = String(query || '').trim();
  if (!OWNER.test(name)) return [];
  try {
    const user = await ask(`users/${name}`, fetchFn);
    return [person('github', user.login, user.login, user.avatar_url)];
  } catch (err) {
    if (err.code === 'NOT_FOUND') return [];
    throw err;
  }
}

async function getAuthorProjects(owner, game, settings, fetchFn, limit) {
  const list = await ask(`users/${checked(owner, OWNER)}/repos?sort=pushed&per_page=${limit}`, fetchFn);
  return (Array.isArray(list) ? list : []).filter((r) => !r.fork).map((r) => ({
    projectId: r.full_name, name: r.name, kind: 'mod', iconUrl: httpsOrNull(r.owner && r.owner.avatar_url),
    downloads: count(null), url: `https://github.com/${r.full_name}`, updatedAt: r.pushed_at, createdAt: r.created_at,
  }));
}

module.exports = { parseRepo, search, getInfo, getChangelog, getProjects, getAuthors, findAuthors, getAuthorProjects };
