'use strict';

// Sandboxed preload: may only require 'electron', so channel names are literals.
// test/ipc-contract.test.js keeps them in sync with ipcChannels.js.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  getState: () => ipcRenderer.invoke('tracker:getState'),
  search: (query, kind, source, sort, offset, limit) => ipcRenderer.invoke('tracker:search', query, kind, source, sort, offset, limit),
  addEntry: (result) => ipcRenderer.invoke('tracker:addEntry', result),
  removeEntry: (id) => ipcRenderer.invoke('tracker:removeEntry', id),
  refreshAll: () => ipcRenderer.invoke('tracker:refreshAll'),
  saveSettings: (settings) => ipcRenderer.invoke('tracker:saveSettings', settings),
  updateEntry: (id, patch) => ipcRenderer.invoke('tracker:updateEntry', id, patch),
  markSeen: (id) => ipcRenderer.invoke('tracker:markSeen', id),
  openUrl: (url) => ipcRenderer.invoke('tracker:openUrl', url),
  exportCsv: () => ipcRenderer.invoke('tracker:exportCsv'),
  createList: (name) => ipcRenderer.invoke('tracker:createList', name),
  deleteList: (id) => ipcRenderer.invoke('tracker:deleteList', id),
  setActiveList: (id) => ipcRenderer.invoke('tracker:setActiveList', id),
  exportList: () => ipcRenderer.invoke('tracker:exportList'),
  importList: () => ipcRenderer.invoke('tracker:importList'),
  importMods: () => ipcRenderer.invoke('tracker:importMods'),
  getChangelog: (entryId, releaseId) => ipcRenderer.invoke('tracker:getChangelog', entryId, releaseId),
  getDependencies: (entryId) => ipcRenderer.invoke('tracker:getDependencies', entryId),
  getContents: (entryId) => ipcRenderer.invoke('tracker:getContents', entryId),
  installUpdate: (entryId) => ipcRenderer.invoke('tracker:installUpdate', entryId),
  installAll: () => ipcRenderer.invoke('tracker:installAll'),
  restoreUpdate: (entryId) => ipcRenderer.invoke('tracker:restoreUpdate', entryId),
  prismImport: (entryId) => ipcRenderer.invoke('tracker:prismImport', entryId),
  addMany: (results) => ipcRenderer.invoke('tracker:addMany', results),
  removeMany: (ids) => ipcRenderer.invoke('tracker:removeMany', ids),
  choosePrism: () => ipcRenderer.invoke('tracker:choosePrism'),
  setGame: (game) => ipcRenderer.invoke('tracker:setGame', game),
  importWorkshop: () => ipcRenderer.invoke('tracker:importWorkshop'),
  findCreators: (source, projectId) => ipcRenderer.invoke('tracker:findCreators', source, projectId),
  searchCreators: (query, source) => ipcRenderer.invoke('tracker:searchCreators', query, source),
  followCreator: (creator) => ipcRenderer.invoke('tracker:followCreator', creator),
  unfollowCreator: (id) => ipcRenderer.invoke('tracker:unfollowCreator', id),
  exportBackup: () => ipcRenderer.invoke('tracker:exportBackup'),
  importBackup: () => ipcRenderer.invoke('tracker:importBackup'),
  onChanged: (callback) => ipcRenderer.on('tracker:changed', () => callback()),
});
