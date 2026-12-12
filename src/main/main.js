'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {
  app, BrowserWindow, dialog, ipcMain, Menu, safeStorage, screen, shell, Tray,
} = require('electron');
const { CHANNELS, CHANGED_EVENT } = require('./ipcChannels');
const { createStore } = require('./store');
const { createHandlers } = require('./handlers');
const { createFetchWithTimeout } = require('./fetchWithTimeout');
const { createRateLimitedFetch } = require('./rateLimit');
const { hashJars } = require('./modsFolder');
const { steamRoot, libraryFolders, workshopIds } = require('./steamLocal');
const { gameOfList } = require('../shared/games');
const { t } = require('../shared/i18n');
const { loadWindowState, saveWindowState } = require('./windowState');

const ICON = path.join(__dirname, '..', 'assets', 'icon.png');
const MAX_LIST_BYTES = 5 * 1024 * 1024;
const MAX_BACKUP_BYTES = 20 * 1024 * 1024;
const DOWNLOAD_TIMEOUT_MS = 5 * 60 * 1000;
// Passed by the Windows login item, so a start at sign-in stays in the tray.
const HIDDEN_ARG = '--hidden';

let win = null;
let tray = null;
let timer = null;
let quitting = false;
let background = false;

function createWindow(show = true) {
  const stateFile = path.join(app.getPath('userData'), 'window.json');
  const saved = loadWindowState(stateFile, screen.getAllDisplays().map((d) => d.workArea));
  win = new BrowserWindow({
    show,
    width: saved ? saved.width : 1100,
    height: saved ? saved.height : 700,
    ...(saved && saved.x !== undefined ? { x: saved.x, y: saved.y } : {}),
    title: 'Mod Update Tracker',
    autoHideMenuBar: true,
    icon: ICON,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: path.join(__dirname, 'preload.js'),
    },
  });
  if (saved && saved.maximized) win.maximize();
  let saveTimer = null;
  const remember = () => {
    if (!win || win.isMinimized()) return;
    const { x, y, width, height } = win.getNormalBounds();
    saveWindowState(stateFile, { x, y, width, height, maximized: win.isMaximized() });
  };
  const rememberSoon = () => { clearTimeout(saveTimer); saveTimer = setTimeout(remember, 500); };
  win.on('resize', rememberSoon);
  win.on('move', rememberSoon);
  win.on('maximize', rememberSoon);
  win.on('unmaximize', rememberSoon);
  // Keep the renderer on the local page.
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event) => event.preventDefault());
  // With background checks on, closing the window only hides it to the tray.
  win.on('close', (event) => {
    if (background && !quitting) {
      event.preventDefault();
      win.hide();
    }
  });
  win.on('closed', () => { win = null; });
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
}

function showWindow() {
  if (!win) createWindow();
  else {
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  }
}

// A second copy would overwrite the same data file, so it only brings up the first one.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', showWindow);
  app.on('before-quit', () => { quitting = true; });
  app.on('window-all-closed', () => app.quit());
  app.whenReady().then(start);
}

function start() {
  app.setAppUserModelId('com.modupdatetracker.app');
  const codec = safeStorage.isEncryptionAvailable()
    ? {
      encrypt: (text) => safeStorage.encryptString(text).toString('base64'),
      decrypt: (blob) => safeStorage.decryptString(Buffer.from(blob, 'base64')),
    }
    : undefined;
  const store = createStore(path.join(app.getPath('userData'), 'tracker-data.json'), codec);
  const handlers = createHandlers({
    store,
    // Retries sit outside the timeout, so each attempt gets its own.
    fetchFn: createRateLimitedFetch(createFetchWithTimeout()),
    downloadFetch: createFetchWithTimeout(globalThis.fetch, DOWNLOAD_TIMEOUT_MS),
    now: () => new Date(),
    openExternal: (url) => shell.openExternal(url),
  });

  async function backgroundCheck() {
    // Flagged creator projects count too, keyed by date so a further update notifies again.
    const flagged = (state) => [
      ...state.entries.filter((e) => e.isNew).map((e) => ({ key: e.id, name: e.name })),
      ...state.creators.flatMap((c) => c.projects.filter((p) => p.flag)
        .map((p) => ({ key: `${c.id}/${p.projectId}/${p.updatedAt}`, name: `${p.name} (${c.name})` }))),
    ];
    const before = new Set(flagged(await handlers.getState()).map((f) => f.key));
    const data = await handlers.refreshAll();
    const fresh = flagged(data).filter((f) => !before.has(f.key));
    if (win) win.webContents.send(CHANGED_EVENT);
    if (fresh.length && tray) {
      const names = fresh.slice(0, 4).map((e) => e.name).join(', ');
      const more = fresh.length > 4 ? ` +${fresh.length - 4}` : '';
      tray.displayBalloon({
        title: t(data.settings.language, 'notify.title', { count: fresh.length }),
        content: names + more,
        iconType: 'info',
      });
    }
  }

  function applyBackground(settings) {
    background = settings.background === true;
    clearInterval(timer);
    timer = null;
    if (!background) {
      if (tray) tray.destroy();
      tray = null;
      return;
    }
    if (!tray) {
      tray = new Tray(ICON);
      tray.on('click', showWindow);
      tray.on('balloon-click', showWindow);
    }
    const label = (key) => t(settings.language, key);
    tray.setToolTip(label('app.title'));
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: label('tray.open'), click: showWindow },
      { label: label('tray.check'), click: () => backgroundCheck().catch(() => {}) },
      { type: 'separator' },
      { label: label('tray.quit'), click: () => app.quit() },
    ]));
    timer = setInterval(() => backgroundCheck().catch(() => {}), settings.checkHours * 3600 * 1000);
  }

  // The portable build unpacks to a temporary folder, so the login item must point at
  // the .exe the user actually has. Running from source registers nothing.
  function applyLoginItem(settings) {
    if (!app.isPackaged) return;
    app.setLoginItemSettings({
      openAtLogin: settings.startWithWindows === true,
      path: process.env.PORTABLE_EXECUTABLE_FILE || process.execPath,
      args: [HIDDEN_ARG],
    });
  }

  async function saveTo(defaultPath, extension, content) {
    const options = { defaultPath, filters: [{ name: extension.toUpperCase(), extensions: [extension] }] };
    const { canceled, filePath } = await dialog.showSaveDialog(win, options);
    if (canceled || !filePath) return { canceled: true };
    fs.writeFileSync(filePath, content, 'utf8');
    return { canceled: false, path: filePath };
  }

  ipcMain.handle(CHANNELS.getState, (_event, ...args) => handlers.getState(...args));
  ipcMain.handle(CHANNELS.search, (_event, ...args) => handlers.search(...args));
  ipcMain.handle(CHANNELS.addEntry, (_event, ...args) => handlers.addEntry(...args));
  ipcMain.handle(CHANNELS.removeEntry, (_event, ...args) => handlers.removeEntry(...args));
  ipcMain.handle(CHANNELS.refreshAll, (_event, ...args) => handlers.refreshAll(...args));
  ipcMain.handle(CHANNELS.saveSettings, async (_event, ...args) => {
    const data = await handlers.saveSettings(...args);
    applyBackground(data.settings);
    applyLoginItem(data.settings);
    return data;
  });
  ipcMain.handle(CHANNELS.updateEntry, (_event, ...args) => handlers.updateEntry(...args));
  ipcMain.handle(CHANNELS.markSeen, (_event, ...args) => handlers.markSeen(...args));
  ipcMain.handle(CHANNELS.openUrl, (_event, ...args) => handlers.openUrl(...args));
  // BOM so Excel reads the file as UTF-8.
  ipcMain.handle(CHANNELS.exportCsv, async () => saveTo('mod-update-tracker.csv', 'csv', `\uFEFF${await handlers.buildCsv()}`));
  ipcMain.handle(CHANNELS.createList, (_event, ...args) => handlers.createList(...args));
  ipcMain.handle(CHANNELS.deleteList, (_event, ...args) => handlers.deleteList(...args));
  ipcMain.handle(CHANNELS.setActiveList, (_event, ...args) => handlers.setActiveList(...args));
  ipcMain.handle(CHANNELS.exportList, async () => saveTo('mod-list.json', 'json', await handlers.exportList()));
  // Paths always come from a dialog here, never from the renderer.
  ipcMain.handle(CHANNELS.importList, async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog(win, {
      properties: ['openFile'], filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (canceled || !filePaths[0]) return { canceled: true };
    if (fs.statSync(filePaths[0]).size > MAX_LIST_BYTES) return { error: 'BAD_FILE' };
    return handlers.importList(fs.readFileSync(filePaths[0], 'utf8'));
  });
  ipcMain.handle(CHANNELS.importMods, async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog(win, {
      properties: ['openDirectory'], defaultPath: path.join(app.getPath('appData'), '.minecraft', 'mods'),
    });
    if (canceled || !filePaths[0]) return { canceled: true };
    return handlers.importMods(await hashJars(filePaths[0]), filePaths[0]);
  });
  ipcMain.handle(CHANNELS.getChangelog, (_event, ...args) => handlers.getChangelog(...args));
  ipcMain.handle(CHANNELS.getDependencies, (_event, ...args) => handlers.getDependencies(...args));
  ipcMain.handle(CHANNELS.getContents, (_event, ...args) => handlers.getContents(...args));
  ipcMain.handle(CHANNELS.installUpdate, (_event, ...args) => handlers.installUpdate(...args));
  ipcMain.handle(CHANNELS.installAll, () => handlers.installAll());
  ipcMain.handle(CHANNELS.restoreUpdate, (_event, ...args) => handlers.restoreUpdate(...args));
  ipcMain.handle(CHANNELS.prismImport, (_event, ...args) => handlers.prismImport(...args));
  ipcMain.handle(CHANNELS.addMany, (_event, ...args) => handlers.addMany(...args));
  ipcMain.handle(CHANNELS.removeMany, (_event, ...args) => handlers.removeMany(...args));
  // The path comes from this dialog, never from the renderer.
  ipcMain.handle(CHANNELS.choosePrism, async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog(win, {
      properties: ['openFile'], filters: [{ name: 'Prism Launcher', extensions: ['exe'] }],
    });
    if (canceled || !filePaths[0]) return { canceled: true };
    return handlers.setPrismPath(filePaths[0]);
  });

  ipcMain.handle(CHANNELS.setGame, (_event, ...args) => handlers.setGame(...args));
  ipcMain.handle(CHANNELS.importWorkshop, async () => {
    const data = await handlers.getState();
    const root = steamRoot();
    if (!root) return { error: 'NO_STEAM' };
    return handlers.importWorkshop(workshopIds(gameOfList(data, data.activeList).steamAppId, libraryFolders(root)));
  });

  ipcMain.handle(CHANNELS.exportBackup, async () => saveTo('mod-tracker-backup.json', 'json', await handlers.exportBackup()));
  ipcMain.handle(CHANNELS.importBackup, async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog(win, {
      properties: ['openFile'], filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (canceled || !filePaths[0]) return { canceled: true };
    if (fs.statSync(filePaths[0]).size > MAX_BACKUP_BYTES) return { error: 'BAD_FILE' };
    return handlers.importBackup(fs.readFileSync(filePaths[0], 'utf8'));
  });
  ipcMain.handle(CHANNELS.findGames, (_event, query) => handlers.findGames(query));
  ipcMain.handle(CHANNELS.addGame, (_event, game) => handlers.addGame(game));
  ipcMain.handle(CHANNELS.removeGame, (_event, id) => handlers.removeGame(id));
  ipcMain.handle(CHANNELS.setGameOrder, (_event, ids) => handlers.setGameOrder(ids));
  ipcMain.handle(CHANNELS.findCreators, (_event, ...args) => handlers.findCreators(...args));
  ipcMain.handle(CHANNELS.searchCreators, (_event, ...args) => handlers.searchCreators(...args));
  ipcMain.handle(CHANNELS.followCreator, (_event, ...args) => handlers.followCreator(...args));
  ipcMain.handle(CHANNELS.unfollowCreator, (_event, ...args) => handlers.unfollowCreator(...args));

  handlers.getState().then((data) => {
    applyBackground(data.settings);
    applyLoginItem(data.settings);
    // Without a tray to live in, a hidden window could not be reached.
    const hidden = process.argv.includes(HIDDEN_ARG) && data.settings.background === true;
    createWindow(!hidden);
  });
}
