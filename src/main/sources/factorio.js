'use strict';

// The Factorio mod portal. Reading needs no key. It has no text search, so the whole
// list (one large request) is kept for an hour and searched here.
const { getJson, count, dated, checked, release, person, each } = require('./http');

const API = 'https://mods.factorio.com/api/mods';
const ASSETS = 'https://assets-mod.factorio.com';
const NAME = /^(?!\.\.?$)[\w .-]{1,100}$/;
const OWNER = /^[\w.-]{1,64}$/;
const KEEP_MS = 3600000;
const HISTORY = 20;

const lists = new WeakMap(); // per fetch function, so tests do not share
const page = (name) => `https://mods.factorio.com/mod/${encodeURIComponent(name)}`;
const released = (m) => (m.latest_release && m.latest_release.released_at) || '';

async function everyMod(fetchFn) {
  const kept = lists.get(fetchFn);
  if (kept && Date.now() - kept.at < KEEP_MS) return kept.mods;
  const body = await getJson(`${API}?page_size=max`, fetchFn);
  const mods = (body && body.results) || [];
  lists.set(fetchFn, { at: Date.now(), mods });
  return mods;
}

const full = (name, fetchFn) => getJson(`${API}/${encodeURIComponent(checked(name, NAME))}/full`, fetchFn);

const toResult = (m) => ({
  source: 'factorio',
  projectId: m.name,
  name: m.title || m.name,
  kind: 'mod',
  summary: String(m.summary || '').slice(0, 200),
  iconUrl: m.thumbnail && m.thumbnail !== '/assets/.thumb.png' ? ASSETS + m.thumbnail : null,
  downloads: count(m.downloads_count),
});

const ORDER = {
  downloads: (a, b) => b.downloads_count - a.downloads_count,
  popular: (a, b) => b.score - a.score,
  updated: (a, b) => released(b).localeCompare(released(a)),
};

async function search(query, kind, game, settings, fetchFn, sort, offset, limit) {
  const text = String(query || '').trim().toLowerCase();
  if (kind === 'modpack' || (text === '' && sort === 'relevance')) return [];
  const rank = (m) => {
    const title = String(m.title).toLowerCase();
    if (title === text) return 0;
    return title.startsWith(text) ? 1 : 2;
  };
  const hits = (await everyMod(fetchFn))
    .filter((m) => !text || `${m.title}\n${m.name}`.toLowerCase().includes(text));
  hits.sort(ORDER[sort] || ((a, b) => rank(a) - rank(b) || ORDER.downloads(a, b)));
  return hits.slice(offset, offset + limit).map(toResult);
}

async function getInfo(name, settings, fetchFn) {
  const mod = await full(name, fetchFn);
  const releases = (mod.releases || []).filter((r) => dated(r.released_at))
    .sort((a, b) => Date.parse(b.released_at) - Date.parse(a.released_at)).slice(0, HISTORY);
  const history = releases.map((r) => {
    const info = r.info_json || {};
    // "base >= 2.0"; a leading ?, ! or (?) marks an optional or unwanted one.
    const requires = (info.dependencies || [])
      .filter((d) => !/^\s*(\?|!|\(\?\))/.test(d))
      .map((d) => String(d).replace(/^\s*~\s*/, '').split(/\s*[<>=]/)[0].trim())
      .filter((d) => d && d !== 'base');
    return release({
      id: r.version, versionName: r.version, publishedAt: r.released_at,
      gameVersions: info.factorio_version ? [info.factorio_version] : [], requires,
    });
  });
  return { latest: history[0] || null, history, compat: [], stats: { downloads: mod.downloads_count }, url: page(mod.name) };
}

// One changelog file covers every version; this cuts out the one asked for.
async function getChangelog(name, version, settings, fetchFn) {
  const mod = await full(name, fetchFn);
  const blocks = String(mod.changelog || '').split(/^-{20,}\s*$/m);
  const block = blocks.find((b) => b.split('\n').some((line) => line.trim() === `Version: ${version}`));
  return block ? block.trim() : '';
}

const getProjects = (ids, settings, fetchFn) => each(ids, async (id) => toResult(await full(id, fetchFn)));

async function getAuthors(name, settings, fetchFn) {
  const mod = await full(name, fetchFn);
  return [person('factorio', mod.owner, mod.owner, null)];
}

async function findAuthors(query, game, settings, fetchFn) {
  const needle = String(query || '').trim().toLowerCase();
  if (!needle) return [];
  const owners = [...new Set((await everyMod(fetchFn)).map((m) => m.owner))];
  return owners.filter((o) => String(o).toLowerCase().includes(needle))
    .sort((a, b) => a.length - b.length).slice(0, 10).map((o) => person('factorio', o, o, null));
}

async function getAuthorProjects(owner, game, settings, fetchFn, limit) {
  checked(owner, OWNER);
  const own = (await everyMod(fetchFn)).filter((m) => m.owner === owner).sort(ORDER.updated).slice(0, limit);
  // The list names no creation date; the newest release stands in for it.
  return own.map((m) => ({
    projectId: m.name, name: m.title || m.name, kind: 'mod', iconUrl: null, downloads: count(m.downloads_count),
    url: page(m.name), updatedAt: released(m), createdAt: released(m),
  }));
}

module.exports = { search, getInfo, getChangelog, getProjects, getAuthors, findAuthors, getAuthorProjects };
