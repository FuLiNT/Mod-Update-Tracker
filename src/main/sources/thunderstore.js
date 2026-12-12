'use strict';

// Thunderstore. No key. Package details come from the public API; search, version lists and
// category filters from the endpoints the site itself uses.
const { makeError, codeForStatus } = require('./errors');

const SITE = 'https://thunderstore.io';
const EXPERIMENTAL = `${SITE}/api/experimental`;
const CYBERSTORM = `${SITE}/api/cyberstorm`;
const PAGE = 20; // the site's listing page size
const ORDER = { relevance: 'most-downloaded', downloads: 'most-downloaded', popular: 'top-rated', updated: 'last-updated' };
const NAME = /^\w{1,128}$/;
const HISTORY = 20;

const httpsOrNull = (url) => (typeof url === 'string' && url.startsWith('https://') ? url : null);
const title = (name) => String(name).replace(/_/g, ' ');

async function getJson(url, fetchFn) {
  let res;
  try {
    res = await fetchFn(url);
  } catch (err) {
    throw makeError('NETWORK', err && err.message);
  }
  if (!res.ok) throw makeError(codeForStatus(res.status), `HTTP ${res.status}`);
  try {
    return await res.json();
  } catch (err) {
    throw makeError('UNKNOWN', err && err.message);
  }
}

// "namespace/name", checked so that it cannot reach another path.
function split(projectId) {
  const [namespace, name, extra] = String(projectId).split('/');
  if (extra !== undefined || !NAME.test(namespace || '') || !NAME.test(name || '')) throw makeError('NOT_FOUND');
  return { namespace, name };
}

const getPackage = (projectId, fetchFn) => {
  const { namespace, name } = split(projectId);
  return getJson(`${EXPERIMENTAL}/package/${namespace}/${name}/`, fetchFn);
};

function toResult(hit, kind) {
  return {
    source: 'thunderstore',
    projectId: `${hit.namespace}/${hit.name}`,
    name: title(hit.name),
    kind,
    summary: String(hit.description || '').slice(0, 200),
    iconUrl: httpsOrNull(hit.icon_url),
    downloads: Number.isFinite(hit.download_count) ? hit.download_count : null,
  };
}

const isPack = (hit) => (hit.categories || []).some((c) => c && c.slug === 'modpacks');

/** The community and package of a pasted package link. */
function parseLink(text) {
  const link = String(text || '').trim().match(/^(?:https?:\/\/)?(?:www\.)?thunderstore\.io\/c\/([a-z0-9-]+)\/p\/(\w+)\/(\w+)/i);
  return link ? { community: link[1].toLowerCase(), projectId: `${link[2]}/${link[3]}` } : null;
}

async function modpackCategory(community, fetchFn) {
  const body = await getJson(`${CYBERSTORM}/community/${community}/filters/`, fetchFn);
  const found = ((body && body.package_categories) || []).find((c) => c && c.slug === 'modpacks');
  return found ? String(found.id) : null;
}

async function listing(path, params, fetchFn) {
  const body = await getJson(`${CYBERSTORM}/listing/${path}/?${params}`, fetchFn);
  return (body && Array.isArray(body.results)) ? body : { results: [], next: null };
}

async function search(query, kind, community, fetchFn, sort = 'relevance', offset = 0, limit = PAGE) {
  const text = String(query || '').trim();
  const link = parseLink(text);
  if (link) {
    if (link.community !== community) throw makeError('WRONG_GAME');
    if (offset) return [];
    const pkg = await getPackage(link.projectId, fetchFn);
    const listed = (pkg.community_listings || []).find((l) => l && l.community === community);
    const latest = pkg.latest || {};
    return [toResult({ namespace: pkg.namespace, name: pkg.name, description: latest.description, icon_url: latest.icon },
      listed && (listed.categories || []).includes('Modpacks') ? 'modpack' : 'mod')];
  }
  if (text === '' && sort === 'relevance') return [];
  const category = await modpackCategory(community, fetchFn);
  if (kind === 'modpack' && !category) return [];
  const results = [];
  let page = Math.floor(offset / PAGE) + 1;
  let skip = offset % PAGE;
  while (results.length < limit) {
    const params = new URLSearchParams({ page: String(page), ordering: ORDER[sort] || ORDER.relevance });
    if (text) params.set('q', text);
    if (category) params.set(kind === 'modpack' ? 'included_categories' : 'excluded_categories', category);
    const body = await listing(community, params, fetchFn);
    results.push(...body.results.slice(skip, skip + limit - results.length).map((hit) => toResult(hit, kind)));
    if (!body.next) break;
    page += 1;
    skip = 0;
  }
  return results;
}

/** Newest version first, each in the shape a release row needs. */
async function versions(projectId, fetchFn) {
  const { namespace, name } = split(projectId);
  const list = await getJson(`${CYBERSTORM}/package/${namespace}/${name}/versions/`, fetchFn);
  return (Array.isArray(list) ? list : [])
    .filter((v) => v && !Number.isNaN(Date.parse(v.datetime_created)))
    .sort((a, b) => Date.parse(b.datetime_created) - Date.parse(a.datetime_created))
    .slice(0, HISTORY)
    .map((v) => ({
      id: String(v.version_number), versionName: String(v.version_number), publishedAt: v.datetime_created,
      gameVersions: [], channel: 'release', loaders: [], requires: [],
    }));
}

async function getInfo(projectId, fetchFn) {
  const pkg = await getPackage(projectId, fetchFn);
  const history = await versions(projectId, fetchFn);
  const newest = pkg.latest || {};
  // "namespace-name-1.2.3"; neither part may hold a dash.
  const requires = (Array.isArray(newest.dependencies) ? newest.dependencies : [])
    .map((d) => String(d).split('-')).filter((p) => p.length === 3).map(([ns, n]) => `${ns}/${n}`);
  if (history.length) history[0] = { ...history[0], requires };
  let stats = null;
  try {
    const { namespace, name } = split(projectId);
    const metrics = await getJson(`${SITE}/api/v1/package-metrics/${namespace}/${name}/`, fetchFn);
    if (Number.isFinite(metrics.downloads)) stats = { downloads: metrics.downloads, likes: Number(metrics.rating_score) || 0 };
  } catch (err) {
    // Counts are extra; the releases matter.
  }
  return { latest: history[0] || null, history, compat: [], stats, url: httpsOrNull(pkg.package_url) };
}

async function getChangelog(projectId, version, fetchFn) {
  const { namespace, name } = split(projectId);
  if (!/^[\w.+-]{1,64}$/.test(String(version))) throw makeError('NOT_FOUND');
  const body = await getJson(`${EXPERIMENTAL}/package/${namespace}/${name}/${version}/changelog/`, fetchFn);
  return String((body && body.markdown) || '');
}

async function getProjects(ids, fetchFn) {
  const found = [];
  for (const id of ids.slice(0, 100)) {
    try {
      const pkg = await getPackage(id, fetchFn);
      const latest = pkg.latest || {};
      found.push({ projectId: `${pkg.namespace}/${pkg.name}`, name: title(pkg.name), kind: 'mod', iconUrl: httpsOrNull(latest.icon), summary: latest.description || '' });
    } catch (err) {
      // One that is gone does not hide the others.
    }
  }
  return found;
}

// A package's team is its creator.
const person = (namespace) => ({ source: 'thunderstore', creatorId: namespace, name: namespace, iconUrl: null });

async function getTeam(projectId) {
  return [person(split(projectId).namespace)];
}

async function getTeamPackages(namespace, community, fetchFn, limit) {
  if (!NAME.test(String(namespace))) throw makeError('NOT_FOUND');
  const found = [];
  for (let page = 1; found.length < limit; page += 1) {
    const params = new URLSearchParams({ page: String(page), ordering: 'last-updated' });
    const body = await listing(`${community}/${namespace}`, params, fetchFn);
    for (const hit of body.results) {
      const { projectId, name, iconUrl, downloads } = toResult(hit, 'mod');
      found.push({
        projectId, name, kind: isPack(hit) ? 'modpack' : 'mod', iconUrl, downloads,
        url: `${SITE}/c/${community}/p/${projectId}/`, updatedAt: hit.last_updated, createdAt: hit.datetime_created,
      });
    }
    if (!body.next) break;
  }
  return found.slice(0, limit);
}

/** A team by its exact name, when it has something for this game. */
async function findTeam(query, community, fetchFn) {
  const name = String(query || '').trim();
  if (!NAME.test(name)) return [];
  try {
    return (await getTeamPackages(name, community, fetchFn, 1)).length ? [person(name)] : [];
  } catch (err) {
    if (err.code === 'NOT_FOUND') return [];
    throw err;
  }
}

/** Every game Thunderstore hosts. */
async function getCommunities(fetchFn) {
  const found = [];
  let url = `${EXPERIMENTAL}/community/`;
  for (let page = 0; url && url.startsWith(`${SITE}/`) && page < 30; page += 1) {
    const body = await getJson(url, fetchFn);
    found.push(...((body && body.results) || []));
    url = body && body.pagination && body.pagination.next_link;
  }
  return found;
}

module.exports = { parseLink, search, getInfo, getChangelog, getProjects, getTeam, getTeamPackages, findTeam, getCommunities };
