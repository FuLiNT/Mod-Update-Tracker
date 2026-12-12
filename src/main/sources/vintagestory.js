'use strict';

// The Vintage Story mod database. No key.
const { getJson, httpsOrNull, count, dated, checked, release, person, each } = require('./http');
const { makeError } = require('./errors');

const API = 'https://mods.vintagestory.at/api';
const SITE = 'https://mods.vintagestory.at';
const ORDER = { relevance: 'downloads', downloads: 'downloads', popular: 'trendingpoints', updated: 'lastreleased' };
const ID = /^\d{1,10}$/;
const HISTORY = 20;

// "2026-12-12 03:38:58", taken as UTC.
const at = (text) => (typeof text === 'string' && text ? `${text.replace(' ', 'T')}Z` : '');
const page = (m) => (m.urlalias ? `${SITE}/${encodeURIComponent(m.urlalias)}` : `${SITE}/show/mod/${m.assetid}`);

async function mods(params, fetchFn) {
  const body = await getJson(`${API}/mods?${new URLSearchParams(params)}`, fetchFn);
  return (body && body.mods) || [];
}

async function full(id, fetchFn) {
  const body = await getJson(`${API}/mod/${checked(id, ID)}`, fetchFn);
  if (!body || !body.mod) throw makeError('NOT_FOUND');
  return body.mod;
}

const toResult = (m) => ({
  source: 'vintagestory',
  projectId: String(m.modid),
  name: m.name,
  kind: 'mod',
  summary: String(m.summary || '').slice(0, 200),
  iconUrl: httpsOrNull(m.logo || m.logofile),
  downloads: count(m.downloads),
});

async function search(query, kind, game, settings, fetchFn, sort, offset, limit) {
  const text = String(query || '').trim();
  if (kind === 'modpack' || (text === '' && sort === 'relevance')) return [];
  const params = { orderby: ORDER[sort] || ORDER.relevance, orderdirection: 'desc' };
  if (text) params.text = text;
  // The API has no paging.
  return (await mods(params, fetchFn)).slice(offset, offset + limit).map(toResult);
}

async function getInfo(id, settings, fetchFn) {
  const mod = await full(id, fetchFn);
  const history = (mod.releases || [])
    .map((r) => release({
      id: String(r.releaseid), versionName: String(r.modversion), publishedAt: at(r.created),
      gameVersions: r.tags || [], channel: /-(dev|pre|rc)/i.test(r.modversion) ? 'beta' : 'release',
    }))
    .filter((r) => dated(r.publishedAt))
    .sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt))
    .slice(0, HISTORY);
  return { latest: history[0] || null, history, compat: [], stats: { downloads: mod.downloads, likes: mod.follows }, url: page(mod) };
}

async function getChangelog(id, releaseId, settings, fetchFn) {
  const mod = await full(id, fetchFn);
  const found = (mod.releases || []).find((r) => String(r.releaseid) === String(releaseId));
  return String((found && found.changelog) || '');
}

const getProjects = (ids, settings, fetchFn) => each(ids, async (id) => toResult(await full(id, fetchFn)));

async function authors(name, fetchFn) {
  const body = await getJson(`${API}/authors?name=${encodeURIComponent(name)}`, fetchFn);
  return (body && body.authors) || [];
}

async function findAuthors(query, game, settings, fetchFn) {
  const name = String(query || '').trim();
  if (!name) return [];
  return (await authors(name, fetchFn)).slice(0, 10).map((a) => person('vintagestory', a.userid, a.name, null));
}

async function getAuthors(id, settings, fetchFn) {
  const mod = await full(id, fetchFn);
  const found = (await authors(mod.author, fetchFn)).find((a) => a.name === mod.author);
  return found ? [person('vintagestory', found.userid, found.name, null)] : [];
}

async function getAuthorProjects(userId, game, settings, fetchFn, limit) {
  const list = await mods({ author: checked(userId, ID), orderby: 'lastreleased', orderdirection: 'desc' }, fetchFn);
  return list.slice(0, limit).map((m) => ({
    projectId: String(m.modid), name: m.name, kind: 'mod', iconUrl: httpsOrNull(m.logo), downloads: count(m.downloads),
    url: page(m), updatedAt: at(m.lastreleased), createdAt: at(m.lastreleased),
  }));
}

module.exports = { search, getInfo, getChangelog, getProjects, getAuthors, findAuthors, getAuthorProjects };
