'use strict';

// Steam Workshop. Details and collections need no key; only searching by name does.
const { makeError, codeForStatus } = require('./errors');

const API = 'https://api.steampowered.com';
const APPS = { terraria: 1281930, zomboid: 108600 }; // tModLoader, Project Zomboid
const BATCH = 100;
// EPublishedFileQueryType: 12 text search, 9 total subscriptions, 3 trend, 21 last updated.
const QUERY_TYPE = { relevance: 12, downloads: 9, popular: 3, updated: 21 };
// Game versions as authors tag them: "1.4.4" (tModLoader), "Build 42" (Project Zomboid).
const VERSION_TAG = /^(\d+\.\d+(\.\d+)?|Build \d+)$/i;

const pageUrl = (id) => `https://steamcommunity.com/sharedfiles/filedetails/?id=${encodeURIComponent(id)}`;

/**
 * The item id in a Workshop link, or a bare id.
 * @param {string} text
 * @returns {string|null}
 */
function parseWorkshopId(text) {
  const value = String(text || '').trim();
  if (/^\d{6,20}$/.test(value)) return value;
  const link = value.match(/^(?:https?:\/\/)?(?:www\.)?steamcommunity\.com\/(?:sharedfiles|workshop)\/filedetails\/?\?(?:.*&)?id=(\d{6,20})/i);
  return link ? link[1] : null;
}

async function request(url, fetchFn, init) {
  let res;
  try {
    res = await fetchFn(url, init);
  } catch (e) {
    throw makeError('NETWORK', e && e.message);
  }
  if (!res.ok) throw makeError(codeForStatus(res.status), `HTTP ${res.status}`);
  try {
    return await res.json();
  } catch (e) {
    const timedOut = e && (e.name === 'TimeoutError' || e.name === 'AbortError');
    throw makeError(timedOut ? 'NETWORK' : 'UNKNOWN', e && e.message);
  }
}

function post(method, countName, ids, fetchFn) {
  const body = new URLSearchParams({ [countName]: String(ids.length) });
  ids.forEach((id, i) => body.set(`publishedfileids[${i}]`, id));
  return request(`${API}/ISteamRemoteStorage/${method}/v1/`, fetchFn, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: body.toString(),
  });
}

/**
 * Raw item details by id. Missing, hidden or removed items are left out.
 * @param {string[]} ids
 * @param {Function} fetchFn
 * @returns {Promise<Map<string, any>>}
 */
async function getDetails(ids, fetchFn) {
  const found = new Map();
  for (let i = 0; i < ids.length; i += BATCH) {
    const body = await post('GetPublishedFileDetails', 'itemcount', ids.slice(i, i + BATCH), fetchFn);
    const list = body && body.response && body.response.publishedfiledetails;
    for (const d of Array.isArray(list) ? list : []) {
      if (d && d.result === 1) found.set(String(d.publishedfileid), d);
    }
  }
  return found;
}

// Ids of the items in a collection; empty when the id is not a collection.
async function getChildren(id, fetchFn) {
  const body = await post('GetCollectionDetails', 'collectioncount', [id], fetchFn);
  const found = body && body.response && body.response.collectiondetails;
  const children = found && found[0] && found[0].children;
  return (Array.isArray(children) ? children : []).filter((c) => c && c.filetype !== 2).map((c) => String(c.publishedfileid));
}

const timeOf = (d) => new Date((Number(d.time_updated) || 0) * 1000).toISOString();
const httpsOrNull = (url) => (typeof url === 'string' && url.startsWith('https://') ? url : null);

function toResult(d, kind) {
  return {
    source: 'steam',
    projectId: String(d.publishedfileid),
    name: d.title,
    kind,
    summary: String(d.short_description || d.description || '').replace(/\[[^\]]*\]/g, '').slice(0, 200),
    iconUrl: httpsOrNull(d.preview_url),
    downloads: Number.isFinite(Number(d.subscriptions)) ? Number(d.subscriptions) : null,
  };
}

/**
 * Update time, version tags, counts and page link of an item. A collection is dated by the
 * newest update among itself and its items, since its own date ignores their updates.
 * @param {string} id
 * @param {'mod'|'modpack'} kind
 * @param {Function} fetchFn
 * @param {any} [known] details already fetched in bulk
 */
async function getInfo(id, kind, fetchFn, known) {
  const details = known || (await getDetails([id], fetchFn)).get(String(id));
  if (!details) throw makeError('NOT_FOUND');
  let newest = timeOf(details);
  if (kind === 'modpack') {
    const members = await getDetails(await getChildren(id, fetchFn), fetchFn);
    for (const member of members.values()) {
      if (timeOf(member) > newest) newest = timeOf(member);
    }
  }
  const versions = (Array.isArray(details.tags) ? details.tags : []).map((t) => t && t.tag).filter((t) => VERSION_TAG.test(t));
  const latest = { id: null, versionName: '', publishedAt: newest, gameVersions: versions, channel: 'release', loaders: [], requires: [] };
  const downloads = Number(details.subscriptions);
  const followers = Number(details.favorited);
  return {
    latest,
    history: [latest],
    compat: versions.map((v) => `${v}|*`),
    stats: Number.isFinite(downloads) && Number.isFinite(followers) ? { downloads, followers } : null,
    url: pageUrl(id),
  };
}

const appsOf = (d) => [Number(d.consumer_app_id), Number(d.creator_app_id)];

/**
 * A pasted item as a search result, checked against the game of the open tab.
 * @param {string} id
 * @param {string} game
 * @param {Function} fetchFn
 */
async function lookup(id, game, fetchFn) {
  const details = (await getDetails([id], fetchFn)).get(id);
  if (!details) throw makeError('NOT_FOUND');
  if (!appsOf(details).includes(APPS[game])) throw makeError('WRONG_GAME');
  const children = await getChildren(id, fetchFn);
  return toResult(details, children.length ? 'modpack' : 'mod');
}

/**
 * The mods inside a collection, most recently updated first.
 * @param {string} id
 * @param {Function} fetchFn
 */
async function getContents(id, fetchFn) {
  const members = await getDetails(await getChildren(id, fetchFn), fetchFn);
  return Array.from(members.values())
    .sort((a, b) => b.time_updated - a.time_updated)
    .map((d) => ({ ...toResult(d, 'mod'), publishedAt: timeOf(d) }));
}

/**
 * Search the Workshop by name (needs a Steam Web API key).
 */
async function search(query, kind, game, apiKey, fetchFn, sort = 'relevance', offset = 0, limit = 20) {
  const text = String(query || '').trim();
  if (text === '' && sort === 'relevance') return [];
  const key = String(apiKey || '').trim();
  if (!key) throw makeError('NO_STEAM_KEY');
  const params = new URLSearchParams({
    key,
    appid: String(APPS[game]),
    query_type: String(QUERY_TYPE[text && sort === 'relevance' ? 'relevance' : sort] || QUERY_TYPE.downloads),
    filetype: kind === 'modpack' ? '1' : '0',
    page: String(Math.floor(offset / limit) + 1),
    numperpage: String(limit),
    return_short_description: 'true',
    return_previews: 'true',
  });
  if (text) params.set('search_text', text);
  if (sort === 'popular') params.set('days', '7');
  const body = await request(`${API}/IPublishedFileService/QueryFiles/v1/?${params}`, fetchFn);
  const list = body && body.response && body.response.publishedfiledetails;
  return (Array.isArray(list) ? list : []).filter((d) => d && d.result === 1).map((d) => toResult(d, kind));
}

// People: unlike item details, everything about them needs a key.
function requireKey(apiKey) {
  const key = String(apiKey || '').trim();
  if (!key) throw makeError('NO_STEAM_KEY');
  return key;
}

async function getProfile(steamId, apiKey, fetchFn) {
  const params = new URLSearchParams({ key: requireKey(apiKey), steamids: steamId });
  const body = await request(`${API}/ISteamUser/GetPlayerSummaries/v2/?${params}`, fetchFn);
  const player = body && body.response && body.response.players && body.response.players[0];
  if (!player) return [];
  return [{ source: 'steam', creatorId: String(player.steamid), name: player.personaname, iconUrl: httpsOrNull(player.avatarmedium) }];
}

/** The account that published an item. */
async function getCreator(itemId, apiKey, fetchFn) {
  requireKey(apiKey);
  const details = (await getDetails([itemId], fetchFn)).get(String(itemId));
  if (!details || !details.creator) throw makeError('NOT_FOUND');
  return getProfile(String(details.creator), apiKey, fetchFn);
}

/**
 * A profile from its link, its 17-digit id or its custom address. Display names cannot be
 * searched through the Steam API.
 */
async function findProfile(query, apiKey, fetchFn) {
  const key = requireKey(apiKey);
  const text = String(query || '').trim().replace(/\/+$/, '');
  const id = text.match(/^(?:(?:https?:\/\/)?steamcommunity\.com\/profiles\/)?(\d{17})$/i);
  if (id) return getProfile(id[1], apiKey, fetchFn);
  const vanity = text.match(/^(?:(?:https?:\/\/)?steamcommunity\.com\/id\/)?([\w-]{2,64})$/i);
  if (!vanity) return [];
  const params = new URLSearchParams({ key, vanityurl: vanity[1] });
  const body = await request(`${API}/ISteamUser/ResolveVanityURL/v1/?${params}`, fetchFn);
  const found = body && body.response;
  return found && found.success === 1 ? getProfile(String(found.steamid), apiKey, fetchFn) : [];
}

/** A user's mods and collections for one game. */
async function getUserFiles(steamId, game, apiKey, fetchFn, limit) {
  const key = requireKey(apiKey);
  const files = [];
  for (const [filetype, kind] of [['0', 'mod'], ['1', 'modpack']]) {
    const params = new URLSearchParams({
      key, steamid: steamId, appid: String(APPS[game]), filetype, page: '1', numperpage: String(limit), sortmethod: 'lastupdated',
    });
    const body = await request(`${API}/IPublishedFileService/GetUserFiles/v1/?${params}`, fetchFn);
    const list = body && body.response && body.response.publishedfiledetails;
    for (const d of Array.isArray(list) ? list : []) {
      if (!d || d.result !== 1) continue;
      const { projectId, name, iconUrl, downloads } = toResult(d, kind);
      files.push({
        projectId, name, kind, iconUrl, downloads, url: pageUrl(projectId), updatedAt: timeOf(d),
        createdAt: new Date((Number(d.time_created) || 0) * 1000).toISOString(),
      });
    }
  }
  return files;
}

module.exports = {
  APPS, parseWorkshopId, getDetails, getInfo, getContents, lookup, search, getCreator, findProfile, getUserFiles,
};
