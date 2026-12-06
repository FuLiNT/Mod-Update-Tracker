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
});

module.exports = { CHANNELS };
