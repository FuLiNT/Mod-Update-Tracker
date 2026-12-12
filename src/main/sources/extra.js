'use strict';

// The sources that share one shape; index.js, creators.js and handlers.js hand them
// through here instead of naming each one.
const thunderstore = require('./thunderstore');

const thunder = {
  search: (query, kind, game, settings, fetchFn, sort, offset, limit) => thunderstore.search(query, kind, game.community, fetchFn, sort, offset, limit),
  getInfo: (id, settings, fetchFn) => thunderstore.getInfo(id, fetchFn),
  getChangelog: (id, release, settings, fetchFn) => thunderstore.getChangelog(id, release, fetchFn),
  getProjects: (ids, settings, fetchFn) => thunderstore.getProjects(ids, fetchFn),
  getAuthors: (id) => thunderstore.getTeam(id),
  findAuthors: (query, game, settings, fetchFn) => thunderstore.findTeam(query, game.community, fetchFn),
  getAuthorProjects: (id, game, settings, fetchFn, limit) => thunderstore.getTeamPackages(id, game.community, fetchFn, limit),
};

module.exports = {
  thunderstore: thunder,
  hangar: require('./hangar'),
  spiget: require('./spiget'),
  github: require('./github'),
  factorio: require('./factorio'),
  vintagestory: require('./vintagestory'),
  nexus: require('./nexus'),
  modio: require('./modio'),
};
