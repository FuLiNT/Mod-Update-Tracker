'use strict';

// The games the app tracks: three built in, plus the ones the user adds (saved in
// data.games). Each list belongs to one; `home` is that game's permanent list.
(function (root) {
  const GAMES = Object.freeze([
    { id: 'minecraft', home: 'main', name: 'Minecraft', sources: ['modrinth', 'curseforge', 'hangar', 'spiget'], curseforgeId: 432 },
    { id: 'terraria', home: 'terraria', name: 'Terraria', sources: ['steam'], steamAppId: 1281930 }, // tModLoader
    { id: 'zomboid', home: 'zomboid', name: 'Project Zomboid', sources: ['steam'], steamAppId: 108600 },
  ]);
  const MAX_ADDED = 30;
  const PREFIX = {
    steam: 'steam', curseforge: 'cf', thunderstore: 'ts', factorio: 'fa', vintagestory: 'vs', nexus: 'nx', modio: 'mio',
  };
  const REF_KEY = {
    steam: 'steamAppId', curseforge: 'curseforgeId', thunderstore: 'community',
    factorio: 'factorio', vintagestory: 'vintagestory', nexus: 'nexusDomain', modio: 'modioId',
  };
  // Sources whose references are names; Factorio and Vintage Story have only one game.
  const NAMED = {
    thunderstore: /^[a-z0-9-]{1,37}$/, factorio: /^factorio$/, vintagestory: /^vintagestory$/, nexus: /^[a-z0-9]{1,50}$/,
  };

  // Steam, CurseForge and mod.io number their games; the others name them ("valheim").
  function cleanRef(source, ref) {
    if (NAMED[source]) return typeof ref === 'string' && NAMED[source].test(ref) ? ref : null;
    const id = Number(ref);
    return Number.isInteger(id) && id > 0 && id <= 1e10 ? id : null;
  }

  /**
   * An added game from its parts, or null when they are unusable or name a built-in one.
   * @param {string} source a key of PREFIX
   * @param {number|string} ref how that source identifies the game
   * @param {string} name
   */
  function makeGame(source, ref, name) {
    const title = typeof name === 'string' ? name.trim().slice(0, 60) : '';
    if (!Object.prototype.hasOwnProperty.call(PREFIX, source) || !title) return null;
    const id = cleanRef(source, ref);
    if (id === null) return null;
    if (GAMES.some((g) => g[REF_KEY[source]] === id)) return null;
    const key = `${PREFIX[source]}-${id}`;
    return { id: key, home: key, name: title, sources: [source], [REF_KEY[source]]: id };
  }

  // Saved games, rebuilt from their parts so a damaged file cannot invent fields.
  function cleanGames(list) {
    const out = [];
    for (const g of Array.isArray(list) ? list : []) {
      const source = g && Array.isArray(g.sources) ? g.sources[0] : null;
      const game = source ? makeGame(source, g[REF_KEY[source]], g.name) : null;
      if (game && !out.some((o) => o.id === game.id)) out.push(game);
    }
    return out.slice(0, MAX_ADDED);
  }

  const allGames = (added) => [...GAMES, ...(added || [])];
  // GitHub releases can be followed in every game.
  const sourcesOf = (game) => [...game.sources, 'github'];
  const gameById = (id, added) => allGames(added).find((g) => g.id === id) || GAMES[0];
  const gameOfList = (data, listId) => gameById((data.lists.find((l) => l.id === listId) || {}).game, data.games);

  // Games in the user's order; ones it does not name keep their place at the end.
  function orderGames(games, order) {
    const rank = (g) => {
      const i = (order || []).indexOf(g.id);
      return i < 0 ? Infinity : i;
    };
    return [...games].sort((a, b) => (rank(a) === rank(b) ? 0 : rank(a) - rank(b)));
  }
  const api = { GAMES, MAX_ADDED, makeGame, cleanGames, allGames, sourcesOf, gameById, gameOfList, orderGames };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.games = api;
})(typeof window !== 'undefined' ? window : globalThis);
