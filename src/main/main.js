'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow, dialog, ipcMain, shell } = require('electron');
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
    icon: path.join(__dirname, '..', 'assets', 'icon.png'),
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
  return win;
}

app.whenReady().then(() => {
  const store = createStore(path.join(app.getPath('userData'), 'tracker-data.json'));
  const handlers = createHandlers({
    store,
    fetchFn: createFetchWithTimeout(),
    now: () => new Date(),
    openExternal: (url) => shell.openExternal(url),
  });
  let win = null;

  ipcMain.handle(CHANNELS.getState, (_event, ...args) => handlers.getState(...args));
  ipcMain.handle(CHANNELS.search, (_event, ...args) => handlers.search(...args));
  ipcMain.handle(CHANNELS.addEntry, (_event, ...args) => handlers.addEntry(...args));
  ipcMain.handle(CHANNELS.removeEntry, (_event, ...args) => handlers.removeEntry(...args));
  ipcMain.handle(CHANNELS.refreshAll, (_event, ...args) => handlers.refreshAll(...args));
  ipcMain.handle(CHANNELS.saveSettings, (_event, ...args) => handlers.saveSettings(...args));
  ipcMain.handle(CHANNELS.updateEntry, (_event, ...args) => handlers.updateEntry(...args));
  ipcMain.handle(CHANNELS.markSeen, (_event, ...args) => handlers.markSeen(...args));
  ipcMain.handle(CHANNELS.openUrl, (_event, ...args) => handlers.openUrl(...args));
  ipcMain.handle(CHANNELS.exportCsv, async () => {
    const csv = await handlers.buildCsv();
    const options = { defaultPath: 'mod-update-tracker.csv', filters: [{ name: 'CSV', extensions: ['csv'] }] };
    const { canceled, filePath } = await dialog.showSaveDialog(win, options);
    if (canceled || !filePath) return { canceled: true };
    // BOM so Excel reads the file as UTF-8.
    fs.writeFileSync(filePath, `﻿${csv}`, 'utf8');
    return { canceled: false, path: filePath };
  });

  win = createWindow();
});

app.on('window-all-closed', () => app.quit());
