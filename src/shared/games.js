'use strict';

// The games the app tracks. Each list belongs to one; `home` is that game's permanent list.
(function (root) {
  const GAMES = Object.freeze([
    { id: 'minecraft', home: 'main', sources: ['modrinth', 'curseforge'] },
    { id: 'terraria', home: 'terraria', sources: ['steam'] },
    { id: 'zomboid', home: 'zomboid', sources: ['steam'] },
  ]);
  const gameById = (id) => GAMES.find((g) => g.id === id) || GAMES[0];
  const gameOfList = (data, listId) => gameById((data.lists.find((l) => l.id === listId) || {}).game);
  const api = { GAMES, gameById, gameOfList };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.games = api;
})(typeof window !== 'undefined' ? window : globalThis);
