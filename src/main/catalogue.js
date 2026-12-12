'use strict';

// Finding games to add: Steam games that have a Workshop, and the games of the mod sites.
const steam = require('./sources/steam');
const thunderstore = require('./sources/thunderstore');
const nexus = require('./sources/nexus');
const modio = require('./sources/modio');
const { makeError, codeForStatus } = require('./sources/errors');

const STORE = 'https://store.steampowered.com/api';
const CURSEFORGE = 'https://api.curseforge.com/v1';
const WORKSHOP_CATEGORY = 30;
const CHECKED = 8; // search hits asked about their Workshop, one request each
const PAGE = 50;
const MAX_PAGES = 20;

async function getJson(url, fetchFn, init) {
  let res;
  try {
    res = await fetchFn(url, init);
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

const found = (source, ref, name, iconUrl) => ({
  source, ref, name, iconUrl: typeof iconUrl === 'string' && iconUrl.startsWith('https://') ? iconUrl : null,
});

// The store's facts about one app; null when it is unknown or has no Workshop.
async function workshopApp(appId, fetchFn) {
  const body = await getJson(`${STORE}/appdetails?appids=${appId}&filters=basic,categories`, fetchFn);
  const data = body && body[appId] && body[appId].data;
  // DLC pages list the Workshop too; only the game itself is offered.
  if (data && data.type && data.type !== 'game') return null;
  if (!data || !(data.categories || []).some((c) => c && c.id === WORKSHOP_CATEGORY)) return null;
  return found('steam', appId, data.name, data.header_image);
}

// A store link or app id, or a Workshop item link, names its game without a search.
async function fromLink(text, fetchFn) {
  const store = text.match(/^(?:https?:\/\/)?store\.steampowered\.com\/app\/(\d{1,10})/i) || text.match(/^(\d{1,9})$/);
  if (store) return Number(store[1]);
  if (!/steamcommunity\.com\//i.test(text)) return null;
  const item = steam.parseWorkshopId(text);
  if (!item) return null;
  const details = (await steam.getDetails([item], fetchFn)).get(item);
  return details ? Number(details.consumer_app_id) || null : null;
}

async function searchSteam(text, fetchFn) {
  const linked = await fromLink(text, fetchFn);
  if (linked) {
    const game = await workshopApp(linked, fetchFn);
    return game ? [game] : [];
  }
  const body = await getJson(`${STORE}/storesearch/?term=${encodeURIComponent(text)}&cc=us&l=english`, fetchFn);
  const hits = ((body && body.items) || []).filter((i) => i && i.type === 'app').slice(0, CHECKED);
  const games = [];
  for (const hit of hits) {
    const game = await workshopApp(hit.id, fetchFn);
    if (game) games.push(game);
  }
  return games;
}

async function searchCurseForge(text, apiKey, fetchFn) {
  const needle = text.toLowerCase();
  const games = [];
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const body = await getJson(`${CURSEFORGE}/games?index=${page * PAGE}&pageSize=${PAGE}`, fetchFn, {
      headers: { 'x-api-key': apiKey, Accept: 'application/json' },
    });
    const list = (body && body.data) || [];
    for (const g of list) {
      if (String(g.name).toLowerCase().includes(needle)) {
        games.push(found('curseforge', g.id, g.name, g.assets && g.assets.tileUrl));
      }
    }
    if (list.length < PAGE) break;
  }
  return games.slice(0, 10);
}

// Games on Thunderstore: by name, or from any thunderstore.io/c/<game> link.
async function searchThunderstore(text, fetchFn) {
  const link = text.match(/thunderstore\.io\/c\/([a-z0-9-]+)/i);
  const needle = (link ? link[1] : text).toLowerCase();
  if (needle.length < 2) return [];
  const communities = await thunderstore.getCommunities(fetchFn);
  return communities
    .filter((c) => (link ? c.identifier === needle : String(c.name).toLowerCase().includes(needle)))
    .slice(0, 10)
    .map((c) => found('thunderstore', c.identifier, c.name, null));
}

/**
 * Games matching a name or link. One source failing does not hide the other; the error is
 * thrown only when nothing was found.
 */
// Sites with one game of their own.
const SINGLE = [
  { source: 'factorio', name: 'Factorio', host: 'mods.factorio.com' },
  { source: 'vintagestory', name: 'Vintage Story', host: 'mods.vintagestory.at' },
];

async function searchSingle(text) {
  const needle = text.toLowerCase();
  if (needle.length < 3) return [];
  return SINGLE.filter((s) => s.name.toLowerCase().includes(needle) || needle.includes(s.host))
    .map((s) => found(s.source, s.source, s.name, null));
}

async function searchNexus(text, fetchFn) {
  const link = text.match(/nexusmods\.com\/(?:games\/)?([a-z0-9]+)/i);
  if (link) {
    // A link names the game by its domain; the name is looked up from the same words.
    const domain = link[1].toLowerCase();
    const hit = (await nexus.findGames(domain, fetchFn)).find((g) => g.domainName === domain);
    return [found('nexus', domain, hit ? hit.name : domain, null)];
  }
  if (text.length < 2) return [];
  return (await nexus.findGames(text, fetchFn)).map((g) => found('nexus', g.domainName, g.name, null));
}

async function searchModio(text, settings, fetchFn) {
  const link = text.match(/mod\.io\/g\/([a-z0-9-]+)/i);
  const games = await modio.findGames(link ? link[1].replace(/-/g, ' ') : text, settings, fetchFn);
  return games.map((g) => found('modio', g.id, g.name, g.logo && g.logo.thumb_320x180));
}

// An address of one of the mod sites is answered by that site alone.
function bySiteLink(text, settings, fetchFn) {
  if (/thunderstore\.io/i.test(text)) return searchThunderstore(text, fetchFn);
  if (/nexusmods\.com/i.test(text)) return searchNexus(text, fetchFn);
  if (/(^|\/\/)(www\.)?mod\.io\//i.test(text)) return searchModio(text, settings, fetchFn);
  if (SINGLE.some((s) => text.toLowerCase().includes(s.host))) return searchSingle(text);
  return null;
}

async function findGames(query, settings, fetchFn) {
  const text = String(query || '').trim().slice(0, 200);
  if (!text) return [];
  const key = String((settings && settings.curseforgeApiKey) || '').trim();
  const modioKey = String((settings && settings.modioApiKey) || '').trim();
  const isLink = /^https?:|steam/i.test(text);
  const own = bySiteLink(text, settings, fetchFn);
  const searches = own ? [own] : [
    searchSteam(text, fetchFn),
    ...(isLink ? [] : [searchSingle(text), searchThunderstore(text, fetchFn), searchNexus(text, fetchFn)]),
    ...(key && !isLink ? [searchCurseForge(text, key, fetchFn)] : []),
    ...(modioKey && !isLink ? [searchModio(text, settings, fetchFn)] : []),
  ];
  const results = await Promise.allSettled(searches);
  const games = results.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));
  const failed = results.find((r) => r.status === 'rejected');
  if (!games.length && failed) throw failed.reason;
  return games;
}

module.exports = { findGames };
