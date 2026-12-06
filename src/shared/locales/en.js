'use strict';

const en = {
  'app.title': 'Mod Update Tracker',
  'search.placeholder': 'Search mods and modpacks...',
  'search.add': 'Add',
  'search.tracked': 'Tracked',
  'search.label': 'Search',
  'refresh.busy': 'Refreshing...',
  'search.button': 'Search',
  'search.noResults': 'No results found.',
  'kind.mod': 'Mod',
  'kind.modpack': 'Modpack',
  'filter.all': 'All',
  'column.name': 'Name',
  'column.type': 'Type',
  'column.source': 'Source',
  'column.lastUpdate': 'Last update',
  'column.version': 'Version',
  'column.minecraft': 'Minecraft',
  'column.channel': 'Channel',
  'channel.release': 'Release',
  'channel.beta': 'Beta',
  'channel.alpha': 'Alpha',
  'row.noReleases': 'No releases found',
  'row.remove': 'Remove',
  'refresh.button': 'Refresh',
  'refresh.lastChecked': 'Last checked: {time}',
  'refresh.never': 'Never checked',
  'settings.title': 'Settings',
  'settings.language': 'Language',
  'settings.curseforgeKey': 'CurseForge API key',
  'settings.curseforgeHelp': 'A free CurseForge API key is required to track CurseForge entries. You can request one at console.curseforge.com.',
  'settings.save': 'Save',
  'error.NETWORK': 'Could not reach the server. Check your internet connection.',
  'error.NOT_FOUND': 'The requested item was not found.',
  'error.NO_API_KEY': 'A CurseForge API key is required. Add one in Settings.',
  'error.INVALID_KEY': 'The CurseForge API key is invalid.',
  'error.RATE_LIMITED': 'Too many requests. Please try again later.',
  'error.UNKNOWN': 'Something went wrong. Please try again.',
  'empty.list': 'You are not tracking anything yet. Search to add a mod or modpack.',
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = en;
} else {
  (globalThis.ModTrackerLocales = globalThis.ModTrackerLocales || {}).en = en;
}
