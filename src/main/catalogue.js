'use strict';

// Finding games to add: Steam games that have a Workshop, and CurseForge's games.
const steam = require('./sources/steam');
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

/**
 * Games matching a name or link. One source failing does not hide the other; the error is
 * thrown only when nothing was found.
 */
async function findGames(query, settings, fetchFn) {
  const text = String(query || '').trim().slice(0, 200);
  if (!text) return [];
  const key = String((settings && settings.curseforgeApiKey) || '').trim();
  const searches = [searchSteam(text, fetchFn), ...(key && !/^https?:|steam/i.test(text) ? [searchCurseForge(text, key, fetchFn)] : [])];
  const results = await Promise.allSettled(searches);
  const games = results.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));
  const failed = results.find((r) => r.status === 'rejected');
  if (!games.length && failed) throw failed.reason;
  return games;
}

module.exports = { findGames };
