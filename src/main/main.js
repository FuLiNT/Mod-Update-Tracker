'use strict';

const path = require('node:path');
const { app, BrowserWindow, ipcMain } = require('electron');
const { CHANNELS } = require('./ipcChannels');
const { createStore } = require('./store');
const { createHandlers } = require('./handlers');
const { createFetchWithTimeout } = require('./fetchWithTimeout');

function createWindow() {
  const win = new BrowserWindow({
    width: 1100,
    height: 700,
    title: 'Mod Update Tracker',
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: path.join(__dirname, 'preload.js'),
    },
  });
  // Keep the renderer on the local page.
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event) => event.preventDefault());
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
}

app.whenReady().then(() => {
  const store = createStore(path.join(app.getPath('userData'), 'tracker-data.json'));
  const handlers = createHandlers({ store, fetchFn: createFetchWithTimeout(), now: () => new Date() });

  ipcMain.handle(CHANNELS.getState, (_event, ...args) => handlers.getState(...args));
  ipcMain.handle(CHANNELS.search, (_event, ...args) => handlers.search(...args));
  ipcMain.handle(CHANNELS.addEntry, (_event, ...args) => handlers.addEntry(...args));
  ipcMain.handle(CHANNELS.removeEntry, (_event, ...args) => handlers.removeEntry(...args));
  ipcMain.handle(CHANNELS.refreshAll, (_event, ...args) => handlers.refreshAll(...args));
  ipcMain.handle(CHANNELS.saveSettings, (_event, ...args) => handlers.saveSettings(...args));

  createWindow();
});

app.on('window-all-closed', () => app.quit());
