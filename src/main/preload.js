'use strict';

// Sandboxed preload: may only require 'electron', so channel names are literals.
// test/ipc-contract.test.js keeps them in sync with ipcChannels.js.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  getState: () => ipcRenderer.invoke('tracker:getState'),
  search: (query, kind, source, sort) => ipcRenderer.invoke('tracker:search', query, kind, source, sort),
  addEntry: (result) => ipcRenderer.invoke('tracker:addEntry', result),
  removeEntry: (id) => ipcRenderer.invoke('tracker:removeEntry', id),
  refreshAll: () => ipcRenderer.invoke('tracker:refreshAll'),
  saveSettings: (settings) => ipcRenderer.invoke('tracker:saveSettings', settings),
  updateEntry: (id, patch) => ipcRenderer.invoke('tracker:updateEntry', id, patch),
  markSeen: (id) => ipcRenderer.invoke('tracker:markSeen', id),
  openUrl: (url) => ipcRenderer.invoke('tracker:openUrl', url),
  exportCsv: () => ipcRenderer.invoke('tracker:exportCsv'),
});
