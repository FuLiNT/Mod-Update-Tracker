'use strict';

const CHANNELS = Object.freeze({
  getState: 'tracker:getState',
  search: 'tracker:search',
  addEntry: 'tracker:addEntry',
  removeEntry: 'tracker:removeEntry',
  refreshAll: 'tracker:refreshAll',
  saveSettings: 'tracker:saveSettings',
  updateEntry: 'tracker:updateEntry',
  markSeen: 'tracker:markSeen',
  openUrl: 'tracker:openUrl',
  exportCsv: 'tracker:exportCsv',
  createList: 'tracker:createList',
  deleteList: 'tracker:deleteList',
  setActiveList: 'tracker:setActiveList',
  exportList: 'tracker:exportList',
  importList: 'tracker:importList',
  importMods: 'tracker:importMods',
  getChangelog: 'tracker:getChangelog',
  getDependencies: 'tracker:getDependencies',
  getContents: 'tracker:getContents',
  installUpdate: 'tracker:installUpdate',
  installAll: 'tracker:installAll',
  restoreUpdate: 'tracker:restoreUpdate',
  prismImport: 'tracker:prismImport',
  addMany: 'tracker:addMany',
  removeMany: 'tracker:removeMany',
  choosePrism: 'tracker:choosePrism',
  setGame: 'tracker:setGame',
  importWorkshop: 'tracker:importWorkshop',
  findGames: 'tracker:findGames',
  addGame: 'tracker:addGame',
  removeGame: 'tracker:removeGame',
  setGameOrder: 'tracker:setGameOrder',
  exportBackup: 'tracker:exportBackup',
  importBackup: 'tracker:importBackup',
  findCreators: 'tracker:findCreators',
  searchCreators: 'tracker:searchCreators',
  followCreator: 'tracker:followCreator',
  unfollowCreator: 'tracker:unfollowCreator',
});

// Main -> renderer notice that stored data changed (background check).
const CHANGED_EVENT = 'tracker:changed';

module.exports = { CHANNELS, CHANGED_EVENT };
