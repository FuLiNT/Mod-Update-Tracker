'use strict';

(function () {
  const { t: translate } = globalThis.ModTrackerI18n;
  const { relativeTime } = globalThis.ModTrackerRelativeTime;
  const {
    releaseForVersion, collectVersions, channelCounts, supports, availableUpdate, compareVersions, shortVersion, isStale,
  } = globalThis.ModTrackerInsights;

  const { gameOfList, allGames, sourcesOf, orderGames } = globalThis.games;
  const SOURCE_NAMES = {
    modrinth: 'Modrinth', curseforge: 'CurseForge', steam: 'Steam Workshop', thunderstore: 'Thunderstore',
    hangar: 'Hangar', spiget: 'SpigotMC', github: 'GitHub', factorio: 'Factorio', vintagestory: 'Vintage Story', nexus: 'Nexus Mods', modio: 'mod.io',
  };
  const SORT_KEYS = ['name', 'lastUpdate', 'version', 'minecraft', 'downloads'];
  const LOADERS = [['forge', 'Forge'], ['fabric', 'Fabric'], ['neoforge', 'NeoForge'], ['quilt', 'Quilt']];
  // Results per request; a shorter page means the end was reached.
  const PAGE_SIZES = { scroll: 20, pages: 50 };
  // Table orders offered in the sort box, with their natural direction.
  const TABLE_SORTS = { lastUpdate: -1, name: 1, downloads: -1 };
  const LOAD_MORE_MARGIN = 200; // px from the bottom at which the next page loads

  const state = {
    data: {
      settings: {
        language: 'en', curseforgeApiKey: '', steamApiKey: '', modioApiKey: '', modioApiPath: '', theme: 'dark', autoRefresh: true, background: false, checkHours: 6,
        startWithWindows: false, searchMode: 'scroll', tableSort: 'lastUpdate', layout: 'table', effects: true, ambient: true, glass: true, ageDots: true, charts: true,
        stagger: true, countUp: true, topButton: true, accent: 'game', toasts: true, progress: true, density: 'comfortable', textSize: 'normal', corners: 'normal',
      },
      lists: [{ id: 'main', name: '' }],
      activeList: 'main',
      entries: [],
      creators: [],
      lastCheckedAt: null,
    },
    view: 'lists', // or 'creators'
    shownPlace: '', // game, list, view and layout last drawn
    rowIndex: 0,
    nameFilter: '',
    maxDownloads: 0,
    enterTimer: null,
    found: null, // creator search: null, {loading}, {items} or {error}
    foundSeq: 0,
    openCreators: new Set(), // creators showing all their projects
    filter: 'all',
    versionFilter: '',
    loaderFilter: '',
    sort: { key: 'lastUpdate', dir: -1 },
    extra: new Map(), // lazily loaded detail sections (changelogs, dependencies, contents)
    busyImport: false,
    installing: null, // entry id whose update is downloading
    expanded: new Set(), // entry ids whose details row is open
    drafts: new Map(), // entry id -> unsaved note
    results: null, // null = nothing shown, array = hits, string = error code
    searchSeq: 0,
    page: null, // paging of the current search: {params, mode, size, number, offset, done, loading}
    refreshing: false,
    statusTimer: null,
  };

  const $ = (id) => document.getElementById(id);
  const el = {
    title: $('app-title'),
    langGroup: $('lang-group'),
    settingsBtn: $('settings-btn'),
    settingsPanel: $('settings-panel'),
    settingsTitle: $('settings-title'),
    apiKeyLabel: $('api-key-label'),
    apiKey: $('api-key'),
    modioKeyLabel: $('modio-key-label'),
    modioKey: $('modio-key'),
    modioPathLabel: $('modio-path-label'),
    modioPath: $('modio-path'),
    modioHelp: $('modio-help'),
    gameTabs: $('game-tabs'),
    addGamePanel: $('addgame-panel'),
    viewTabs: $('view-tabs'),
    listsView: $('lists-view'),
    creatorsView: $('creators-view'),
    activityView: $('activity-view'),
    creatorForm: $('creator-form'),
    creatorLabel: $('creator-label'),
    creatorInput: $('creator-input'),
    creatorSource: $('creator-source'),
    creatorSearchBtn: $('creator-search-btn'),
    creatorSeenBtn: $('creator-seen-btn'),
    creatorFound: $('creator-found'),
    creatorMessage: $('creator-message'),
    creatorEmpty: $('creator-empty'),
    creatorList: $('creator-list'),
    steamKeyLabel: $('steam-key-label'),
    steamKey: $('steam-key'),
    saveSteamKey: $('save-steam-key'),
    steamHelp: $('steam-help'),
    saveSettings: $('save-settings'),
    settingsHelp: $('settings-help'),
    themeLabel: $('theme-label'),
    themeSelect: $('theme-select'),
    autoRefresh: $('auto-refresh'),
    autoRefreshLabel: $('auto-refresh-label'),
    searchForm: $('search-form'),
    searchLabel: $('search-label'),
    searchInput: $('search-input'),
    kindSelect: $('kind-select'),
    sourceSelect: $('source-select'),
    sortSelect: $('sort-select'),
    searchBtn: $('search-btn'),
    status: $('status'),
    resultsPanel: $('results-panel'),
    closeResults: $('close-results'),
    results: $('results'),
    resultsMessage: $('results-message'),
    tabs: $('filter-tabs'),
    versionSelect: $('version-select'),
    loaderSelect: $('loader-select'),
    listSelect: $('list-select'),
    newListBtn: $('new-list-btn'),
    newListForm: $('new-list-form'),
    newListName: $('new-list-name'),
    createListBtn: $('create-list-btn'),
    deleteListBtn: $('delete-list-btn'),
    importModsBtn: $('import-mods-btn'),
    importListBtn: $('import-list-btn'),
    exportListBtn: $('export-list-btn'),
    readiness: $('readiness'),
    background: $('background'),
    backgroundLabel: $('background-label'),
    checkHoursLabel: $('check-hours-label'),
    checkHours: $('check-hours'),
    startWithWindows: $('start-with-windows'),
    startWithWindowsLabel: $('start-with-windows-label'),
    empty: $('empty'),
    tableWrap: $('table-wrap'),
    headRow: $('head-row'),
    rows: $('rows'),
    lastChecked: $('last-checked'),
    stats: $('stats'),
    markSeenBtn: $('mark-seen-btn'),
    searchMode: $('search-mode'),
    looks: $('looks'),
    looksTitle: $('looks-title'),
    backupBtn: $('backup-btn'),
    restoreBtn: $('restore-btn'),
    toasts: $('toasts'),
    toTop: $('to-top'),
    nameFilter: $('name-filter'),
    summary: $('summary'),
    searchModeLabel: $('search-mode-label'),
    pager: $('pager'),
    prevPage: $('prev-page'),
    pageLabel: $('page-label'),
    nextPage: $('next-page'),
    followAll: $('follow-all'),
    tableSort: $('table-sort'),
    removeStaleBtn: $('remove-stale-btn'),
    updateAllBtn: $('update-all-btn'),
    exportBtn: $('export-btn'),
    refreshBtn: $('refresh-btn'),
  };

  const lang = () => state.data.settings.language;
  const game = () => gameOfList(state.data, state.data.activeList);
  const onSteam = () => game().sources.includes('steam');
  const notMinecraft = () => game().id !== 'minecraft';
  // A CurseForge game other than Minecraft: mods only, no loaders or modpacks.
  const sources = () => sourcesOf(game());
  // Where nothing but single mods exists, and where releases name no game version.
  const modsOnly = () => !game().sources.some((s) => s === 'modrinth' || s === 'steam' || s === 'thunderstore');
  const unversioned = () => ['thunderstore', 'nexus', 'modio'].includes(game().sources[0]);
  // Elsewhere a `steam.<key>` or `cf.<key>` text, when there is one, replaces the Minecraft wording.
  const t = (key, params) => {
    const prefix = onSteam() ? 'steam' : notMinecraft() ? 'cf' : null;
    if (prefix) {
      const own = translate(lang(), `${prefix}.${key}`, params);
      if (own !== `${prefix}.${key}`) return own;
    }
    return translate(lang(), key, params);
  };
  // Steam mods have no version names, so that column is left out.
  // Thunderstore mods name no game versions, so that column goes too.
  const sortKeys = () => SORT_KEYS.filter((key) => (key !== 'version' || !onSteam()) && (key !== 'minecraft' || !unversioned()));

  function h(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function errorText(code) {
    const key = `error.${code}`;
    const text = t(key);
    return text === key ? t('error.UNKNOWN') : text;
  }

  // A pop-up that goes away by itself; with the setting off, the old status line is used.
  function pushToast(message) {
    const toast = h('div', 'toast', message);
    toast.addEventListener('click', () => toast.remove());
    el.toasts.appendChild(toast);
    while (el.toasts.children.length > 3) el.toasts.firstChild.remove();
    setTimeout(() => toast.classList.add('leaving'), 4500);
    setTimeout(() => toast.remove(), 5000);
  }

  function showStatus(message) {
    const toasts = state.data.settings.toasts !== false;
    el.status.textContent = toasts ? '' : message;
    clearTimeout(state.statusTimer);
    if (toasts) {
      if (message) pushToast(message);
    } else if (message) {
      state.statusTimer = setTimeout(() => { el.status.textContent = ''; }, 6000);
    }
  }

  const ACCENTS = ['game', 'green', 'blue', 'purple', 'orange', 'pink', 'red'];

  // Appearance settings: [name, choices] is a menu, [name] a switch. Texts are look.<name>.
  const LOOKS = [
    ['layout', ['table', 'sidebar', 'cards'], 'layout', 'table'],
    ['density', ['comfortable', 'compact'], 'density', 'comfortable'],
    ['textSize', ['small', 'normal', 'large'], 'text', 'normal'],
    ['corners', ['sharp', 'normal', 'round'], 'corners', 'normal'],
    ['accent', ACCENTS, 'accent', 'game'],
    ['effects'], ['ambient'], ['glass'], ['ageDots'], ['charts'], ['stagger'], ['countUp'], ['topButton'], ['toasts'], ['progress'],
  ];
  const lookEls = {};
  const THEMES = ['system', 'dark', 'light', 'amoled', 'midnight', 'sepia'];

  function buildLooks() {
    for (const [key, choices] of LOOKS) {
      const name = h('span');
      const label = h('label', choices ? '' : 'check');
      const input = choices ? document.createElement('select') : document.createElement('input');
      if (!choices) input.type = 'checkbox';
      label.append(...(choices ? [name, input] : [input, name]));
      input.addEventListener('change', () => saveSettings({ [key]: choices ? input.value : input.checked }));
      lookEls[key] = { name, input };
      el.looks.appendChild(label);
    }
  }

  function renderLooks() {
    el.looksTitle.textContent = t('looks.title');
    for (const [key, choices, prefix, fallback] of LOOKS) {
      const { name, input } = lookEls[key];
      name.textContent = t(`look.${key}`);
      const value = state.data.settings[key];
      if (choices) fillSelect(input, choices.map((c) => [c, t(`${prefix}.${c}`)]), choices.includes(value) ? value : fallback);
      else input.checked = value !== false;
    }
  }

  function ageClass(publishedAt) {
    const days = (Date.now() - Date.parse(publishedAt)) / 86400000;
    if (Number.isNaN(days)) return null;
    if (days <= 7) return 'fresh';
    if (days <= 60) return 'recent';
    return days <= 365 ? 'aging' : 'stale';
  }

  // The progress bar runs while anything is being fetched or written.
  function updateBusy() {
    const busy = state.refreshing || state.installing !== null || state.busyImport
      || Boolean(state.page && state.page.loading) || Boolean(state.found && state.found.loading);
    document.body.classList.toggle('busy', busy);
  }

  function showFailure() {
    showStatus(t('error.UNKNOWN'));
  }

  function formatCount(n) {
    return new Intl.NumberFormat(lang(), { notation: 'compact', maximumFractionDigits: 1 }).format(n);
  }

  function icon(url, name) {
    if (typeof url === 'string' && url.startsWith('https://')) {
      const img = document.createElement('img');
      img.className = 'icon';
      img.loading = 'lazy';
      img.alt = '';
      img.src = url;
      return img;
    }
    const first = Array.from(String(name || '?').trim())[0] || '?';
    const ph = h('span', 'icon placeholder', first.toUpperCase());
    ph.setAttribute('aria-hidden', 'true');
    return ph;
  }

  function listEntries() {
    return state.data.entries.filter((e) => (e.lists || ['main']).includes(state.data.activeList));
  }

  function trackedKeys() {
    return new Set(listEntries().map((e) => `${e.source}:${e.projectId}`));
  }

  function fillSelect(select, options, selected) {
    select.textContent = '';
    for (const [value, label] of options) {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = label;
      select.appendChild(option);
    }
    select.value = selected;
  }

  // "system" follows Windows. Light and dark are the base; the other palettes only change
  // colours on top of one of them.
  function applyTheme() {
    const chosen = THEMES.includes(state.data.settings.theme) ? state.data.settings.theme : 'system';
    const palette = chosen === 'system' ? (window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark') : chosen;
    document.documentElement.dataset.palette = palette;
    document.documentElement.dataset.theme = palette === 'light' || palette === 'sepia' ? 'light' : 'dark';
  }

  // One tab per game, built in and added, then the button that opens the panel.
  // Holding a game tab and dragging it onto another moves it there.
  let draggedGame = null;

  async function moveGame(from, to) {
    const ids = orderGames(allGames(state.data.games), state.data.gameOrder).map((g) => g.id);
    const at = ids.indexOf(to);
    if (from === to || at < 0 || !ids.includes(from)) return;
    ids.splice(ids.indexOf(from), 1);
    ids.splice(at, 0, from);
    state.data = { ...state.data, gameOrder: ids };
    renderGameTabs();
    state.data = await window.api.setGameOrder(ids);
  }

  function draggable(btn, id) {
    btn.draggable = true;
    btn.title = t('games.dragHint');
    btn.addEventListener('dragstart', (e) => {
      draggedGame = id;
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', id);
      btn.classList.add('dragging');
    });
    btn.addEventListener('dragend', () => {
      draggedGame = null;
      btn.classList.remove('dragging');
    });
    btn.addEventListener('dragover', (e) => {
      if (!draggedGame || draggedGame === id) return;
      e.preventDefault();
      btn.classList.add('drop-target');
    });
    btn.addEventListener('dragleave', () => btn.classList.remove('drop-target'));
    btn.addEventListener('drop', (e) => {
      e.preventDefault();
      btn.classList.remove('drop-target');
      if (draggedGame) moveGame(draggedGame, id);
    });
  }

  function renderGameTabs() {
    const games = orderGames(allGames(state.data.games), state.data.gameOrder);
    el.gameTabs.textContent = '';
    for (const g of games) {
      const active = g.id === game().id;
      // The same game can be added from two places; those say which is which.
      const twin = games.some((o) => o !== g && o.name === g.name);
      const btn = h('button', active ? 'tab active' : 'tab', twin ? `${g.name} · ${SOURCE_NAMES[g.sources[0]]}` : g.name);
      btn.type = 'button';
      btn.dataset.game = g.id;
      btn.setAttribute('aria-pressed', String(active));
      btn.addEventListener('click', () => onGame(g.id));
      draggable(btn, g.id);
      el.gameTabs.appendChild(btn);
    }
    const add = h('button', 'add-game', `+ ${t('addGame.title')}`);
    add.type = 'button';
    add.setAttribute('aria-expanded', String(!el.addGamePanel.hidden));
    add.addEventListener('click', () => {
      el.addGamePanel.hidden = !el.addGamePanel.hidden;
      add.setAttribute('aria-expanded', String(!el.addGamePanel.hidden));
      renderAddGame();
      if (!el.addGamePanel.hidden) globalThis.ModTrackerAddGame.focus();
    });
    el.gameTabs.appendChild(add);
    if (!el.addGamePanel.hidden) renderAddGame();
  }

  function renderAddGame() {
    if (el.addGamePanel.hidden) return;
    globalThis.ModTrackerAddGame.view(detailsUi, el.addGamePanel);
  }

  async function onAddGame(found) {
    try {
      const res = await window.api.addGame({ source: found.source, ref: found.ref, name: found.name });
      if (res.error) {
        showStatus(errorText(res.error));
        renderAddGame();
        return;
      }
      el.addGamePanel.hidden = true;
      resetForGame();
      applyData(res.data);
    } catch (err) {
      showFailure();
    }
  }

  function onRemoveGame(g) {
    if (!window.confirm(t('addGame.confirmRemove', { name: g.name }))) {
      renderAddGame();
      return Promise.resolve();
    }
    resetForGame();
    return runListAction(() => window.api.removeGame(g.id));
  }

  // Drops what was on screen for the game being left.
  function resetForGame() {
    state.searchSeq += 1;
    state.results = null;
    state.page = null;
    state.versionFilter = '';
    state.loaderFilter = '';
    state.filter = 'all';
    state.expanded.clear();
    el.searchInput.value = '';
    el.newListForm.hidden = true;
    el.creatorInput.value = '';
    el.nameFilter.value = '';
    state.nameFilter = '';
    state.found = null;
    state.foundSeq += 1;
  }

  function renderStatic() {
    document.documentElement.lang = lang();
    applyTheme();
    document.title = t('app.title');
    el.title.textContent = t('app.title');
    el.settingsBtn.textContent = t('settings.title');
    el.settingsTitle.textContent = t('settings.title');
    el.apiKeyLabel.textContent = t('settings.curseforgeKey');
    el.modioKeyLabel.textContent = t('settings.modioKey');
    el.modioPathLabel.textContent = t('settings.modioPath');
    el.modioHelp.textContent = t('settings.modioHelp');
    el.steamKeyLabel.textContent = t('settings.steamKey');
    el.steamHelp.textContent = t('settings.steamHelp');
    el.saveSteamKey.textContent = t('settings.save');
    el.gameTabs.setAttribute('aria-label', t('game.label'));
    renderGameTabs();
    for (const option of el.sourceSelect.options) {
      option.hidden = !sources().includes(option.value);
      option.disabled = option.hidden;
    }
    if (!sources().includes(el.sourceSelect.value)) el.sourceSelect.value = sources()[0];
    el.sourceSelect.hidden = sources().length === 1;
    el.loaderSelect.hidden = notMinecraft();
    el.versionSelect.hidden = unversioned();
    el.kindSelect.options[1].hidden = modsOnly();
    el.kindSelect.options[1].disabled = modsOnly();
    if (modsOnly()) el.kindSelect.value = 'mod';
    el.tabs.hidden = modsOnly();
    el.settingsHelp.textContent = t('settings.curseforgeHelp');
    el.saveSettings.textContent = t('settings.save');
    el.themeLabel.textContent = t('settings.theme');
    fillSelect(el.themeSelect, THEMES.map((key) => [key, t(`theme.${key}`)]), THEMES.includes(state.data.settings.theme) ? state.data.settings.theme : 'system');
    el.autoRefreshLabel.textContent = t('settings.autoRefresh');
    el.autoRefresh.checked = state.data.settings.autoRefresh !== false;
    el.searchLabel.textContent = t('search.label');
    el.searchInput.placeholder = t('search.placeholder');
    el.searchBtn.textContent = t('search.button');
    el.closeResults.textContent = t('search.close');
    fillSelect(
      el.sortSelect,
      ['relevance', 'downloads', 'popular', 'updated'].map((key) => [key, t(`sort.${key}`)]),
      el.sortSelect.value || 'relevance',
    );
    el.sortSelect.setAttribute('aria-label', t('sort.label'));
    el.kindSelect.setAttribute('aria-label', t('search.kind'));
    el.sourceSelect.setAttribute('aria-label', t('search.source'));
    el.kindSelect.options[0].textContent = t('kind.mod');
    el.kindSelect.options[1].textContent = t('kind.modpack');
    el.langGroup.setAttribute('aria-label', t('settings.language'));
    for (const btn of el.langGroup.querySelectorAll('.lang-btn')) {
      const active = btn.dataset.lang === lang();
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    }
    const filterLabels = { all: t('filter.all'), mod: t('kind.mod'), modpack: t('kind.modpack') };
    for (const btn of el.tabs.querySelectorAll('.tab')) {
      btn.textContent = filterLabels[btn.dataset.filter];
      const active = btn.dataset.filter === state.filter;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    }
    renderHead();
    el.backgroundLabel.textContent = t('settings.background');
    el.background.checked = state.data.settings.background === true;
    el.checkHoursLabel.textContent = t('settings.checkHours');
    el.startWithWindowsLabel.textContent = t('settings.startWithWindows');
    el.startWithWindows.checked = state.data.settings.startWithWindows === true;
    fillSelect(
      el.checkHours,
      [1, 3, 6, 12, 24].map((n) => [String(n), t('settings.hours', { count: n })]),
      String(state.data.settings.checkHours || 6),
    );
    el.newListBtn.textContent = t('list.new');
    el.createListBtn.textContent = t('list.create');
    el.newListName.placeholder = t('list.name');
    el.deleteListBtn.textContent = t('list.delete');
    el.importModsBtn.textContent = t('action.importMods');
    el.importModsBtn.hidden = notMinecraft() && !onSteam();
    el.importListBtn.textContent = t('action.importList');
    el.exportListBtn.textContent = t('action.exportList');
    el.markSeenBtn.textContent = t('action.markAllSeen');
    const looks = state.data.settings;
    const root = document.documentElement.dataset;
    const on = (value) => (value === false ? 'off' : 'on');
    root.layout = looks.layout || 'table';
    root.density = looks.density || 'comfortable';
    root.text = looks.textSize || 'normal';
    root.corners = looks.corners || 'normal';
    for (const flag of ['effects', 'ambient', 'glass', 'toasts', 'progress', 'stagger', 'topButton']) root[flag] = on(looks[flag]);
    root.accent = ACCENTS.includes(looks.accent) ? looks.accent : 'game';
    root.game = game().id; // each game has its own accent colour
    renderLooks();
    el.toTop.title = t('look.topButton');
    el.toTop.setAttribute('aria-label', t('look.topButton'));
    el.backupBtn.textContent = t('backup.save');
    el.restoreBtn.textContent = t('backup.restore');
    el.nameFilter.placeholder = t('filter.name');
    el.nameFilter.setAttribute('aria-label', t('filter.name'));
    el.searchModeLabel.textContent = t('settings.searchMode');
    fillSelect(el.searchMode, [['scroll', t('searchMode.scroll')], ['pages', t('searchMode.pages')]], state.data.settings.searchMode || 'scroll');
    el.prevPage.textContent = t('page.prev');
    el.nextPage.textContent = t('page.next');
    el.exportBtn.textContent = t('action.export');
  }

  function renderHead() {
    el.headRow.textContent = '';
    for (const key of sortKeys()) {
      const th = h('th');
      th.scope = 'col';
      const active = state.sort.key === key;
      const arrow = active ? (state.sort.dir > 0 ? ' ▲' : ' ▼') : '';
      const btn = h('button', 'sort-head', t(`column.${key}`) + arrow);
      btn.type = 'button';
      btn.addEventListener('click', () => {
        // Names start A-Z; dates, versions and counts start newest/largest.
        const first = key === 'name' ? 1 : -1;
        state.sort = { key, dir: active ? -state.sort.dir : first };
        renderHead();
        renderTable();
      });
      th.appendChild(btn);
      if (active) th.setAttribute('aria-sort', state.sort.dir > 0 ? 'ascending' : 'descending');
      el.headRow.appendChild(th);
    }
    const actionsTh = h('th');
    actionsTh.scope = 'col';
    actionsTh.appendChild(h('span', 'sr-only', t('row.remove')));
    el.headRow.appendChild(actionsTh);
  }

  function listName(list) {
    return list.name || t('list.main');
  }

  // The version list depends on the entries, so it is rebuilt with the table.
  function renderFilters() {
    const lists = state.data.lists.filter((l) => (l.game || 'minecraft') === game().id);
    fillSelect(el.listSelect, lists.map((l) => [l.id, listName(l)]), state.data.activeList);
    el.listSelect.setAttribute('aria-label', t('list.label'));
    el.deleteListBtn.disabled = state.data.activeList === game().home;
    fillSelect(el.loaderSelect, [['', t('filter.allLoaders')], ...LOADERS], state.loaderFilter);
    el.loaderSelect.setAttribute('aria-label', t('filter.loader'));
    const versions = collectVersions(listEntries());
    if (state.versionFilter && !versions.includes(state.versionFilter)) state.versionFilter = '';
    fillSelect(
      el.versionSelect,
      [['', t('filter.allVersions')], ...versions.map((v) => [v, v])],
      state.versionFilter,
    );
    el.versionSelect.setAttribute('aria-label', t('filter.version'));
    fillSelect(el.tableSort, Object.keys(TABLE_SORTS).map((key) => [key, t(`order.${key}`)]), state.sort.key);
    el.tableSort.setAttribute('aria-label', t('sort.label'));
    const stale = staleEntries().length;
    el.removeStaleBtn.hidden = stale === 0;
    el.removeStaleBtn.textContent = t('action.removeStale', { count: stale });
  }

  function resultItem(r, tracked) {
    const li = h('li', 'result');
    li.appendChild(icon(r.iconUrl, r.name));
    const body = h('div', 'result-body');
    body.appendChild(h('div', 'result-name', r.name));
    const summary = r.summary || '';
    const downloads = Number.isFinite(r.downloads) ? `${t('details.downloads', { count: formatCount(r.downloads) })} · ` : '';
    body.appendChild(h('div', 'result-summary', downloads + summary));
    body.appendChild(globalThis.ModTrackerCreators.followBox(detailsUi, r.source, r.projectId));
    li.appendChild(body);
    li.appendChild(h('span', 'badge source', SOURCE_NAMES[r.source]));
    const isTracked = tracked.has(`${r.source}:${r.projectId}`);
    const btn = h('button', isTracked ? '' : 'primary', isTracked ? t('search.tracked') : t('search.add'));
    btn.type = 'button';
    btn.disabled = isTracked;
    if (!isTracked) btn.addEventListener('click', () => onAdd(r, btn));
    li.appendChild(btn);
    return li;
  }

  // Page controls, shown only in the 50-per-page mode.
  function renderPager() {
    updateBusy();
    const page = state.page;
    const shown = page !== null && page.mode === 'pages' && Array.isArray(state.results) && !el.resultsPanel.hidden;
    el.pager.hidden = !shown;
    if (!shown) return;
    const tracked = trackedKeys();
    const open = state.results.filter((r) => !tracked.has(`${r.source}:${r.projectId}`)).length;
    el.pageLabel.textContent = t('page.label', { page: page.number + 1 });
    el.prevPage.disabled = page.loading || page.number === 0;
    el.nextPage.disabled = page.loading || page.done;
    el.followAll.disabled = page.loading || open === 0;
    el.followAll.textContent = t(page.adding ? 'search.followingAll' : 'search.followAll', { count: open });
  }

  function renderResults() {
    const scrollTop = el.results.scrollTop; // adding an entry rebuilds the list; keep the position
    el.results.textContent = '';
    el.resultsMessage.hidden = true;
    el.pager.hidden = true;
    if (state.results === null) {
      el.resultsPanel.hidden = true;
      return;
    }
    el.resultsPanel.hidden = false;
    if (typeof state.results === 'string') {
      el.resultsMessage.textContent = errorText(state.results);
      el.resultsMessage.className = 'help error-text';
      el.resultsMessage.hidden = false;
      return;
    }
    if (state.results.length === 0) {
      el.resultsMessage.textContent = t('search.noResults');
      el.resultsMessage.className = 'help';
      el.resultsMessage.hidden = false;
      return;
    }
    const tracked = trackedKeys();
    for (const r of state.results) el.results.appendChild(resultItem(r, tracked));
    el.results.scrollTop = scrollTop;
    renderPager();
  }

  function minecraftCell(release) {
    const versions = Array.isArray(release.gameVersions) ? release.gameVersions : [];
    const shown = versions.slice(0, 3).join(', ');
    const extra = versions.length > 3 ? ` +${versions.length - 3}` : '';
    const td = h('td', 'mc', shown + extra);
    td.title = versions.join(', ');
    return td;
  }

  function whenSpan(publishedAt) {
    const when = h('span', 'when', relativeTime(publishedAt, new Date(), lang()));
    when.dataset.publishedAt = publishedAt;
    const age = ageClass(publishedAt);
    if (age && state.data.settings.ageDots !== false) when.dataset.age = age;
    const date = new Date(publishedAt);
    if (!Number.isNaN(date.getTime())) when.title = date.toLocaleString(lang());
    return when;
  }

  function channelBadge(channel) {
    const safe = ['release', 'beta', 'alpha'].includes(channel) ? channel : 'release';
    return h('span', `badge channel-${safe}`, t(`channel.${safe}`));
  }

  // Required dependencies of the newest release that the active list does not have.
  function missingDependencies(entry, have) {
    const requires = (entry.latest && entry.latest.requires) || [];
    return requires.filter((id) => !have.has(`${entry.source}:${id}`)).length;
  }

  const detailsUi = {
    t,
    h,
    state,
    lang,
    fillSelect,
    whenSpan,
    channelBadge,
    formatCount,
    errorText,
    trackedKeys,
    settings: () => state.data.settings,
    addGame: (found) => onAddGame(found),
    removeGame: (g) => onRemoveGame(g),
    entries: () => listEntries(),
    rerender: () => {
      renderResults();
      renderTable();
      renderCreators();
    },
    icon,
    game: () => game().id,
    sourceName: (source) => SOURCE_NAMES[source],
    open: (url) => window.api.openUrl(url).catch(showFailure),
    follow: (creator) => onFollow(creator),
    unfollow: (creator) => onUnfollow(creator),
    add: (project) => onAdd(project),
    addMany: (projects) => runListAction(() => window.api.addMany(projects)),
    saveNote: (id, note) => onSaveNote(id, note),
    install: (entry) => onInstall(entry),
    restore: (entry) => onRestore(entry),
    prism: (entry) => onPrism(entry),
  };

  // Projects of this game's creators that are new or updated and not yet seen.
  const flaggedCount = (gameId) => state.data.creators
    .filter((c) => !gameId || c.game === gameId)
    .reduce((sum, c) => sum + c.projects.filter((p) => p.flag).length, 0);

  function renderCreators() {
    updateBusy();
    const creators = state.view === 'creators';
    el.listsView.hidden = state.view !== 'lists';
    el.creatorsView.hidden = !creators;
    el.activityView.hidden = state.view !== 'activity';
    const flagged = flaggedCount(game().id);
    el.viewTabs.setAttribute('aria-label', t('view.label'));
    for (const btn of el.viewTabs.querySelectorAll('.tab')) {
      const active = btn.dataset.view === state.view;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
      const count = btn.dataset.view === 'creators' && flagged ? ` (${flagged})` : '';
      btn.textContent = t(`view.${btn.dataset.view}`) + count;
    }
    if (state.view === 'activity') globalThis.ModTrackerActivity.view(detailsUi, { root: el.activityView });
    if (!creators) return;
    for (const option of el.creatorSource.options) {
      option.hidden = !sources().includes(option.value);
      option.disabled = option.hidden;
    }
    if (!sources().includes(el.creatorSource.value)) el.creatorSource.value = sources()[0];
    el.creatorSource.hidden = sources().length === 1;
    el.creatorSource.setAttribute('aria-label', t('search.source'));
    el.creatorLabel.textContent = t('creator.label');
    el.creatorInput.placeholder = t(`creator.placeholder.${el.creatorSource.value}`);
    el.creatorSearchBtn.textContent = t('search.button');
    el.creatorSeenBtn.textContent = t('action.markAllSeen');
    el.creatorSeenBtn.disabled = flaggedCount() === 0;
    globalThis.ModTrackerCreators.view(detailsUi, {
      found: el.creatorFound, message: el.creatorMessage, followed: el.creatorList, empty: el.creatorEmpty,
    });
  }

  async function onCreatorSearch(event) {
    event.preventDefault();
    const query = el.creatorInput.value.trim();
    if (!query) return;
    const seq = ++state.foundSeq;
    state.found = { loading: true };
    renderCreators();
    let result;
    try {
      result = await window.api.searchCreators(query, el.creatorSource.value);
    } catch (err) {
      result = { error: 'UNKNOWN' };
    }
    if (seq !== state.foundSeq) return;
    state.found = result;
    renderCreators();
  }

  async function onFollow(creator) {
    try {
      const res = await window.api.followCreator(creator);
      if (res.error) {
        showStatus(errorText(res.error));
        detailsUi.rerender(); // gives the button back
        return;
      }
      applyData(res.data);
      showStatus(t('creator.followed', { name: creator.name }));
    } catch (err) {
      showFailure();
    }
  }

  async function onUnfollow(creator) {
    if (!window.confirm(t('creator.confirmUnfollow', { name: creator.name }))) return;
    await runListAction(() => window.api.unfollowCreator(creator.id));
  }

  function renderDetails(entry) {
    const tr = h('tr', 'details-row');
    const td = h('td');
    td.colSpan = sortKeys().length + 1;
    td.appendChild(globalThis.ModTrackerDetails.build(detailsUi, entry));
    tr.appendChild(td);
    return tr;
  }

  function renderRow(entry, release, have) {
    const tr = document.createElement('tr');
    tr.dataset.id = entry.id;
    tr.style.setProperty('--i', String(Math.min(state.rowIndex++, 24)));
    if (entry.isNew) tr.classList.add('is-new');
    const open = state.expanded.has(entry.id);

    const nameTd = h('td', 'name-cell');
    const wrap = h('div', 'name-wrap');
    const toggle = h('button', 'toggle', open ? '▾' : '▸');
    toggle.type = 'button';
    toggle.title = t('row.details');
    toggle.setAttribute('aria-label', `${t('row.details')}: ${entry.name}`);
    toggle.setAttribute('aria-expanded', String(open));
    toggle.addEventListener('click', () => onToggle(entry));
    wrap.appendChild(toggle);
    wrap.appendChild(icon(entry.iconUrl, entry.name));
    const star = h('button', entry.pinned ? 'star pinned' : 'star', entry.pinned ? '★' : '☆');
    star.type = 'button';
    star.title = t(entry.pinned ? 'row.unpin' : 'row.pin');
    star.setAttribute('aria-label', `${t(entry.pinned ? 'row.unpin' : 'row.pin')}: ${entry.name}`);
    star.setAttribute('aria-pressed', String(Boolean(entry.pinned)));
    star.addEventListener('click', async () => {
      try {
        applyData(await window.api.updateEntry(entry.id, { pinned: !entry.pinned }));
      } catch (err) {
        showFailure();
      }
    });
    wrap.appendChild(star);
    // Type and source sit under the name instead of taking two columns.
    const title = h('div', 'entry-title');
    title.appendChild(h('span', 'entry-name', entry.name));
    title.appendChild(h('span', 'entry-meta', `${t(`kind.${entry.kind}`)} · ${SOURCE_NAMES[entry.source]}`));
    wrap.appendChild(title);
    if (availableUpdate(entry)) wrap.appendChild(h('span', 'badge warn', t('row.updateAvailable')));
    const missing = missingDependencies(entry, have);
    if (missing > 0) wrap.appendChild(h('span', 'badge error', t('row.missingDeps', { count: missing })));
    nameTd.appendChild(wrap);
    tr.appendChild(nameTd);

    const updTd = h('td', 'update-cell');
    if (release) {
      updTd.appendChild(whenSpan(release.publishedAt));
    } else if (!entry.error) {
      // With a filter on, a match older than the stored history has no release to show.
      const filtered = state.versionFilter && entry.latest;
      updTd.appendChild(h('span', 'muted', t(filtered ? 'row.olderRelease' : 'row.noReleases')));
    }
    if (entry.isNew) updTd.appendChild(h('span', 'badge new', t('row.new')));
    if (entry.error) {
      updTd.appendChild(h('span', 'badge error', errorText(entry.error)));
    }
    tr.appendChild(updTd);

    const versionTd = h('td', 'version');
    if (release) {
      const name = h('div', null, shortVersion(release.versionName));
      name.title = release.versionName;
      versionTd.appendChild(name);
      versionTd.appendChild(channelBadge(release.channel));
    }
    if (entry.installed) {
      const mine = h('div', 'entry-meta', t('row.installed', { version: shortVersion(entry.installed.versionName) }));
      mine.title = entry.installed.versionName;
      versionTd.appendChild(mine);
    }
    if (!onSteam()) tr.appendChild(versionTd);
    if (release) {
      if (!unversioned()) tr.appendChild(minecraftCell(release));
    } else {
      tr.appendChild(h('td'));
    }
    const downloads = entry.stats && entry.stats.downloads;
    const numTd = h('td', 'num', Number.isFinite(downloads) ? formatCount(downloads) : '');
    if (Number.isFinite(downloads) && state.maxDownloads > 0 && state.data.settings.charts !== false) {
      const track = h('span', 'bar-track');
      const bar = h('span', 'bar');
      bar.style.width = `${Math.max(3, Math.round((downloads / state.maxDownloads) * 100))}%`;
      track.appendChild(bar);
      numTd.appendChild(track);
    }
    tr.appendChild(numTd);

    const actTd = h('td', 'actions');
    const link = h('button', 'link', '↗');
    link.type = 'button';
    link.title = t('row.open');
    link.setAttribute('aria-label', `${t('row.open')}: ${entry.name}`);
    link.disabled = !entry.url;
    link.addEventListener('click', () => window.api.openUrl(entry.url).catch(showFailure));
    actTd.appendChild(link);
    const rm = h('button', 'remove', '×');
    rm.type = 'button';
    rm.title = t('row.remove');
    rm.setAttribute('aria-label', `${t('row.remove')}: ${entry.name}`);
    rm.addEventListener('click', () => onRemove(entry.id));
    actTd.appendChild(rm);
    tr.appendChild(actTd);
    return tr;
  }

  // Shown entries whose newest release is more than a year old.
  function staleEntries() {
    const now = new Date();
    return baseEntries().filter((entry) => isStale(entry, now));
  }

  async function onRemoveStale() {
    const stale = staleEntries();
    if (!stale.length) return;
    const names = stale.slice(0, 8).map((e) => e.name).join(', ') + (stale.length > 8 ? ', …' : '');
    if (!window.confirm(t('stale.confirm', { count: stale.length, names }))) return;
    for (const { id } of stale) {
      state.expanded.delete(id);
      state.drafts.delete(id);
    }
    await runListAction(() => window.api.removeMany(stale.map((e) => e.id)));
  }

  // Entries of the active list that pass the type filter.
  function baseEntries() {
    const needle = state.nameFilter;
    return listEntries().filter((entry) => (state.filter === 'all' || entry.kind === state.filter)
      && (!needle || String(entry.name || '').toLowerCase().includes(needle)));
  }

  function sortValue({ entry, release }, key) {
    switch (key) {
      case 'name': return entry.name;
      case 'version': return release ? release.versionName : null;
      case 'minecraft': {
        const versions = release ? release.gameVersions.filter((v) => (onSteam() ? /\d/ : /^\d+\.\d+(\.\d+)?$/).test(v)) : [];
        return versions.sort(compareVersions)[versions.length - 1] || null;
      }
      case 'downloads': return entry.stats ? entry.stats.downloads : null;
      default: return release ? Date.parse(release.publishedAt) : null;
    }
  }

  // Rows without a value sort last in both directions.
  function compareRows(a, b) {
    const { key, dir } = state.sort;
    if (Boolean(a.entry.pinned) !== Boolean(b.entry.pinned)) return a.entry.pinned ? -1 : 1;
    const x = sortValue(a, key);
    const y = sortValue(b, key);
    if (x === null || y === null) return (x === null) - (y === null);
    if (typeof x === 'number') return (x - y) * dir;
    return (key === 'minecraft' ? compareVersions(x, y) : x.localeCompare(y, lang(), { numeric: true })) * dir;
  }

  // Entries to show, each with the release the row displays: the newest one, or with a
  // Minecraft version or loader selected, the newest one built for it.
  function visibleRows() {
    const rows = [];
    const filtering = state.versionFilter || state.loaderFilter;
    for (const entry of baseEntries()) {
      let release = entry.latest;
      if (filtering) {
        release = releaseForVersion(entry, state.versionFilter, state.loaderFilter);
        if (!release && !(state.versionFilter && supports(entry, state.versionFilter, state.loaderFilter))) continue;
      }
      rows.push({ entry, release });
    }
    return rows.sort(compareRows);
  }

  // "Can I move to this version?": how many of the listed entries support it.
  function renderReadiness() {
    const entries = baseEntries();
    el.readiness.hidden = !state.versionFilter || entries.length === 0;
    if (el.readiness.hidden) return;
    const waiting = entries.filter((e) => !supports(e, state.versionFilter, state.loaderFilter));
    const loader = LOADERS.find(([id]) => id === state.loaderFilter);
    const target = loader ? `${state.versionFilter} ${loader[1]}` : state.versionFilter;
    let text = t('ready.summary', { ready: entries.length - waiting.length, total: entries.length, target });
    if (waiting.length) text += ` ${t('ready.waiting', { names: waiting.map((e) => e.name).join(', ') })}`;
    el.readiness.textContent = text;
    el.readiness.classList.toggle('all-ready', waiting.length === 0);
  }

  // Counts of the open list at a glance.
  function renderSummary() {
    const entries = listEntries();
    el.summary.hidden = entries.length === 0;
    el.summary.textContent = '';
    const chips = [
      ['', 'stats.tracked', entries.length],
      ['new', 'summary.new', entries.filter((e) => e.isNew).length],
      ['stale', 'summary.stale', entries.filter((e) => isStale(e, new Date())).length],
    ];
    for (const [kind, key, count] of chips) {
      if (!count) continue;
      const chip = h('span', `chip ${kind}`.trim(), t(key, { count }));
      if (state.data.settings.countUp !== false && state.counting) countUp(chip, key, count);
      el.summary.appendChild(chip);
    }
    state.counting = false;
  }

  // Counts from 0 to the number, only when a list is first shown.
  function countUp(chip, key, count) {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.dataset.effects === 'off') return;
    const start = performance.now();
    const step = (now) => {
      const k = Math.min(1, (now - start) / 600);
      if (!chip.isConnected) return;
      chip.textContent = t(key, { count: Math.round(count * (1 - (1 - k) ** 3)) });
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  // Entrance animation only when something else is opened, not on every redraw.
  function animateOnArrival() {
    const place = [state.data.activeList, state.view, state.data.settings.layout, state.filter].join('|');
    if (place === state.shownPlace) return;
    state.shownPlace = place;
    state.counting = true;
    document.body.classList.add('entering');
    clearTimeout(state.enterTimer);
    state.enterTimer = setTimeout(() => document.body.classList.remove('entering'), 600);
  }

  function renderTable() {
    const entries = listEntries();
    animateOnArrival();
    renderSummary();
    renderFilters();
    renderReadiness();
    el.rows.textContent = '';
    el.empty.textContent = t('empty.list');
    el.empty.hidden = entries.length > 0;
    el.tableWrap.hidden = entries.length === 0;
    const rows = visibleRows();
    state.rowIndex = 0;
    state.maxDownloads = Math.max(0, ...rows.map((r) => (r.entry.stats && Number.isFinite(r.entry.stats.downloads) ? r.entry.stats.downloads : 0)));
    const have = trackedKeys();
    for (const { entry, release } of rows) {
      el.rows.appendChild(renderRow(entry, release, have));
      if (state.expanded.has(entry.id)) el.rows.appendChild(renderDetails(entry));
    }
    renderStats(rows);
  }

  // Counts follow the filters: with a Minecraft version selected, each row's release
  // is the one built for that version, so the channel counts change with it.
  function renderStats(rows) {
    const total = listEntries().length;
    const counts = channelCounts(rows.map((r) => r.release).filter(Boolean));
    const parts = [t('stats.tracked', { count: total })];
    if (rows.length !== total) parts.push(t('stats.shown', { count: rows.length }));
    for (const channel of onSteam() || unversioned() ? [] : ['release', 'beta', 'alpha']) {
      parts.push(`${t(`channel.${channel}`)}: ${counts[channel]}`);
    }
    el.stats.textContent = total === 0 ? '' : parts.join(' · ');
  }

  function renderFooter() {
    const at = state.data.lastCheckedAt;
    el.lastChecked.textContent = at
      ? t('refresh.lastChecked', { time: relativeTime(at, new Date(), lang()) })
      : t('refresh.never');
    el.refreshBtn.disabled = state.refreshing;
    el.refreshBtn.classList.toggle('busy', state.refreshing);
    el.refreshBtn.textContent = state.refreshing ? t('refresh.busy') : t('refresh.button');
    el.markSeenBtn.disabled = !state.data.entries.some((e) => e.isNew) && flaggedCount() === 0;
    const updates = installableUpdates().length;
    const listsOpen = state.view === 'lists';
    el.updateAllBtn.hidden = updates === 0 || !listsOpen;
    el.exportBtn.hidden = !listsOpen;
    el.stats.hidden = !listsOpen;
    el.updateAllBtn.disabled = state.installing !== null;
    el.updateAllBtn.textContent = state.installing === 'all' ? t('details.installing') : t('action.updateAll', { count: updates });
    el.exportBtn.disabled = listEntries().length === 0;
    el.exportListBtn.disabled = listEntries().length === 0;
    el.importModsBtn.disabled = state.busyImport;
    el.importListBtn.disabled = state.busyImport;
    updateBusy();
  }

  // Refresh only the relative-time texts so inputs, search results and the busy button stay untouched.
  function tickTimes() {
    const now = new Date();
    for (const span of el.rows.querySelectorAll('.when[data-published-at]')) {
      span.textContent = relativeTime(span.dataset.publishedAt, now, lang());
    }
    const at = state.data.lastCheckedAt;
    if (at) el.lastChecked.textContent = t('refresh.lastChecked', { time: relativeTime(at, now, lang()) });
  }

  function render() {
    renderStatic();
    renderResults();
    renderTable();
    renderCreators();
    renderFooter();
    animateOnArrival();
  }

  function applyData(data) {
    state.data = data;
    if (document.activeElement !== el.apiKey) el.apiKey.value = data.settings.curseforgeApiKey || '';
    if (document.activeElement !== el.steamKey) el.steamKey.value = data.settings.steamApiKey || '';
    if (document.activeElement !== el.modioKey) el.modioKey.value = data.settings.modioApiKey || '';
    if (document.activeElement !== el.modioPath) el.modioPath.value = data.settings.modioApiPath || '';
    render();
  }

  async function onSearch(event) {
    event.preventDefault();
    const query = el.searchInput.value.trim();
    const sort = el.sortSelect.value || 'relevance';
    // An empty box is allowed when a sort is chosen: it lists the top projects.
    if (!query && sort === 'relevance') return;
    const seq = ++state.searchSeq;
    const params = { query, kind: el.kindSelect.value, source: el.sourceSelect.value, sort };
    const mode = state.data.settings.searchMode === 'pages' ? 'pages' : 'scroll';
    state.page = null;
    await showPage(seq, params, mode, 0);
  }

  // Replace the results with page `number` of a search.
  async function showPage(seq, params, mode, number) {
    const size = PAGE_SIZES[mode];
    try {
      const res = await window.api.search(params.query, params.kind, params.source, params.sort, number * size, size);
      if (seq !== state.searchSeq) return;
      if (res && Array.isArray(res.results)) {
        state.results = res.results;
        state.page = {
          params, mode, size, number, offset: number * size + res.results.length, done: res.results.length < size, loading: false,
        };
      } else {
        state.results = res && res.error ? String(res.error) : [];
        state.page = null;
      }
      renderResults();
      el.results.scrollTop = 0;
      maybeLoadMore();
    } catch (err) {
      if (seq !== state.searchSeq) return;
      state.results = 'UNKNOWN';
      state.page = null;
      renderResults();
    }
  }

  function onTurnPage(step) {
    const page = state.page;
    if (!page || page.loading) return;
    page.loading = true;
    renderPager();
    showPage(++state.searchSeq, page.params, page.mode, page.number + step);
  }

  async function onFollowAll() {
    const page = state.page;
    if (!page || page.loading || !Array.isArray(state.results)) return;
    const tracked = trackedKeys();
    const open = state.results.filter((r) => !tracked.has(`${r.source}:${r.projectId}`));
    if (!open.length) return;
    page.loading = true;
    page.adding = true;
    renderPager();
    try {
      const data = await window.api.addMany(open);
      page.loading = false;
      page.adding = false;
      applyData(data);
      showStatus(t('search.followedAll', { count: open.length }));
    } catch (err) {
      page.loading = false;
      page.adding = false;
      renderPager();
      showFailure();
    }
  }

  // Infinite scroll: when the list is scrolled near its end, fetch and append the next page.
  async function loadMore() {
    const page = state.page;
    if (!page || page.mode !== 'scroll' || page.done || page.loading || !Array.isArray(state.results)) return;
    page.loading = true;
    const seq = state.searchSeq;
    const loading = h('li', 'result loading', t('search.loadingMore'));
    el.results.appendChild(loading);
    try {
      const { query, kind, source, sort } = page.params;
      const res = await window.api.search(query, kind, source, sort, page.offset, page.size);
      if (seq !== state.searchSeq) return;
      if (res && Array.isArray(res.results)) {
        const seen = new Set(state.results.map((r) => `${r.source}:${r.projectId}`));
        const fresh = res.results.filter((r) => !seen.has(`${r.source}:${r.projectId}`));
        page.offset += res.results.length;
        page.done = res.results.length < page.size;
        state.results = state.results.concat(fresh);
        const tracked = trackedKeys();
        // A re-render meanwhile may have taken the "loading" row away.
        for (const r of fresh) el.results.insertBefore(resultItem(r, tracked), loading.isConnected ? loading : null);
      } else {
        page.done = true;
        showStatus(errorText(res && res.error ? String(res.error) : 'UNKNOWN'));
      }
    } catch (err) {
      page.done = true;
      showFailure();
    } finally {
      page.loading = false;
      loading.remove();
    }
    // A page that added nothing visible can leave the list short of a scrollbar: check again.
    maybeLoadMore();
  }

  function maybeLoadMore() {
    const box = el.results;
    if (box.scrollTop + box.clientHeight >= box.scrollHeight - LOAD_MORE_MARGIN) loadMore();
  }

  async function onAdd(result, btn) {
    if (btn) btn.disabled = true;
    try {
      applyData(await window.api.addEntry(result));
    } catch (err) {
      if (btn) btn.disabled = false;
      showFailure();
    }
  }

  // Entries of the active list whose installed mod has a newer build that can be put in place.
  function installableUpdates() {
    return listEntries().filter((e) => e.installed && e.installed.dir && e.installed.file && availableUpdate(e));
  }

  // One file operation at a time: the buttons are disabled while one runs.
  async function runExclusive(id, action) {
    if (state.installing !== null) return;
    state.installing = id;
    render();
    try {
      await action();
    } catch (err) {
      showFailure();
    } finally {
      state.installing = null;
      render();
    }
  }

  function onInstall(entry) {
    if (!window.confirm(t('update.confirm', { old: entry.installed.file }))) return Promise.resolve();
    return runExclusive(entry.id, async () => {
      const res = await window.api.installUpdate(entry.id);
      if (res.error) showStatus(errorText(res.error));
      else {
        state.data = res.data;
        showStatus(t('update.done', { file: res.file, backup: res.backup }));
      }
    });
  }

  function onInstallAll() {
    const count = installableUpdates().length;
    if (!count || !window.confirm(t('update.confirmAll', { count }))) return Promise.resolve();
    return runExclusive('all', async () => {
      const res = await window.api.installAll();
      if (res.error) {
        showStatus(errorText(res.error));
        return;
      }
      state.data = res.data;
      let text = t('update.doneAll', { count: res.done.length });
      if (res.failed.length) {
        const first = res.failed.slice(0, 3).map((f) => `${f.name} (${errorText(f.error)})`).join('; ');
        text += ` ${t('update.failedAll', { count: res.failed.length, names: first })}`;
      }
      showStatus(text);
    });
  }

  function onRestore(entry) {
    if (!window.confirm(t('restore.confirm', { file: entry.installed.file }))) return Promise.resolve();
    return runExclusive(entry.id, async () => {
      const res = await window.api.restoreUpdate(entry.id);
      if (res.error) showStatus(errorText(res.error));
      else {
        state.data = res.data;
        showStatus(t('restore.done', { file: res.file }));
      }
    });
  }

  // Prism Launcher creates the instance itself; its own window takes over from here.
  function onPrism(entry) {
    if (!window.confirm(t('prism.confirm', { name: entry.name, version: shortVersion(entry.latest.versionName) }))) return Promise.resolve();
    return runExclusive(entry.id, async () => {
      let res = await window.api.prismImport(entry.id);
      if (res.error === 'NO_PRISM') {
        showStatus(t('prism.choose'));
        const picked = await window.api.choosePrism();
        if (picked.canceled) return;
        if (picked.error) {
          showStatus(errorText(picked.error));
          return;
        }
        state.data = picked.data;
        res = await window.api.prismImport(entry.id);
      }
      showStatus(res.error ? errorText(res.error) : t('prism.started', { name: res.name }));
    });
  }

  async function runListAction(action) {
    try {
      applyData(await action());
    } catch (err) {
      showFailure();
    }
  }

  async function onCreateList() {
    const name = el.newListName.value.trim();
    if (!name) return;
    el.newListName.value = '';
    el.newListForm.hidden = true;
    await runListAction(() => window.api.createList(name));
  }

  async function onDeleteList() {
    const list = state.data.lists.find((l) => l.id === state.data.activeList);
    if (!list || list.id === game().home || !window.confirm(t('list.confirmDelete', { name: list.name }))) return;
    await runListAction(() => window.api.deleteList(list.id));
  }

  async function onImport(call, message) {
    if (state.busyImport) return;
    state.busyImport = true;
    renderFooter();
    showStatus(t('import.working'));
    try {
      const res = await call();
      if (res.canceled) showStatus('');
      else if (res.error) showStatus(res.error === 'BAD_FILE' ? t('import.badFile') : errorText(res.error));
      else {
        applyData(res.data);
        showStatus(message(res));
      }
    } catch (err) {
      showFailure();
    } finally {
      state.busyImport = false;
      renderFooter();
    }
  }

  async function onExportList() {
    try {
      const res = await window.api.exportList();
      if (res && !res.canceled) showStatus(t('export.saved', { path: res.path }));
    } catch (err) {
      showFailure();
    }
  }

  async function onRemove(id) {
    try {
      state.expanded.delete(id);
      state.drafts.delete(id);
      applyData(await window.api.removeEntry(id));
    } catch (err) {
      showFailure();
    }
  }

  // Opening the details counts as having seen the new release.
  // Open a mod's details: show its list, clear filters that hide it, scroll to it.
  function revealEntry(entry) {
    el.viewTabs.querySelector('[data-view="lists"]').click();
    state.expanded.add(entry.id);
    renderTable();
    const find = () => el.rows.querySelector(`tr[data-id="${CSS.escape(entry.id)}"]`);
    if (!find()) {
      state.filter = 'all';
      state.versionFilter = '';
      state.loaderFilter = '';
      state.nameFilter = '';
      el.nameFilter.value = '';
      renderTable();
    }
    const row = find();
    if (!row) return;
    row.scrollIntoView({ block: 'center', behavior: 'smooth' });
    row.classList.add('found');
    setTimeout(() => row.classList.remove('found'), 1600);
  }

  function paletteItems() {
    const items = [];
    const add = (kind, label, run, hint) => items.push({ kind: t(`palette.kind.${kind}`), label, run, hint });
    for (const btn of el.gameTabs.querySelectorAll('.tab')) {
      const id = btn.dataset.game;
      if (id !== game().id) add('game', btn.textContent, () => onGame(id));
    }
    for (const view of ['lists', 'creators', 'activity']) {
      if (view !== state.view) add('view', t(`view.${view}`), () => el.viewTabs.querySelector(`[data-view="${view}"]`).click());
    }
    for (const list of state.data.lists) {
      if (list.game !== game().id || list.id === state.data.activeList) continue;
      add('list', list.name || t('list.main'), () => {
        el.viewTabs.querySelector('[data-view="lists"]').click();
        el.listSelect.value = list.id;
        el.listSelect.dispatchEvent(new Event('change'));
      });
    }
    add('action', t('refresh.button'), () => el.refreshBtn.click());
    add('action', t('settings.title'), () => el.settingsBtn.click());
    if (!el.markSeenBtn.disabled) add('action', t('action.markAllSeen'), () => el.markSeenBtn.click());
    add('action', t('palette.search'), () => { el.viewTabs.querySelector('[data-view="lists"]').click(); el.searchInput.focus(); });
    for (const entry of listEntries()) add('mod', entry.name, () => revealEntry(entry), `${t(`kind.${entry.kind}`)} · ${SOURCE_NAMES[entry.source]}`);
    return items;
  }

  async function onToggle(entry) {
    if (state.expanded.has(entry.id)) {
      state.expanded.delete(entry.id);
      renderTable();
      return;
    }
    state.expanded.add(entry.id);
    renderTable();
    if (entry.isNew) {
      try {
        applyData(await window.api.markSeen(entry.id));
      } catch (err) {
        showFailure();
      }
    }
  }

  async function onSaveNote(id, note) {
    try {
      state.drafts.delete(id);
      applyData(await window.api.updateEntry(id, { note }));
      showStatus(t('details.saved'));
    } catch (err) {
      showFailure();
    }
  }

  async function onMarkAllSeen() {
    try {
      applyData(await window.api.markSeen('all'));
    } catch (err) {
      showFailure();
    }
  }

  async function onExport() {
    try {
      const res = await window.api.exportCsv();
      if (res && !res.canceled) showStatus(t('export.saved', { path: res.path }));
    } catch (err) {
      showFailure();
    }
  }

  async function onRefresh() {
    if (state.refreshing) return;
    state.refreshing = true;
    renderFooter();
    try {
      state.data = await window.api.refreshAll();
    } catch (err) {
      showFailure();
    } finally {
      state.refreshing = false;
      render();
    }
  }

  async function saveSettings(overrides = {}) {
    try {
      applyData(await window.api.saveSettings({
        ...state.data.settings,
        language: lang(),
        curseforgeApiKey: el.apiKey.value.trim(),
        steamApiKey: el.steamKey.value.trim(),
      modioApiKey: el.modioKey.value.trim(),
      modioApiPath: el.modioPath.value.trim(),
        theme: state.data.settings.theme,
        autoRefresh: state.data.settings.autoRefresh,
        background: state.data.settings.background,
        checkHours: state.data.settings.checkHours,
        startWithWindows: state.data.settings.startWithWindows,
        searchMode: state.data.settings.searchMode,
        tableSort: state.data.settings.tableSort,
        ...overrides,
      }));
    } catch (err) {
      showFailure();
    }
  }

  // Another game: its own list, and nothing left over from the one before.
  function onGame(id) {
    if (id === game().id) return Promise.resolve();
    resetForGame();
    showStatus('');
    if (id !== 'minecraft' && (state.sort.key === 'version' || state.sort.key === 'minecraft')) state.sort = { key: 'lastUpdate', dir: -1 };
    return runListAction(() => window.api.setGame(id));
  }

  function bind() {
    el.saveSteamKey.addEventListener('click', () => saveSettings());
    for (const btn of el.viewTabs.querySelectorAll('.tab')) {
      btn.addEventListener('click', () => {
        state.view = btn.dataset.view;
        render();
      });
    }
    el.creatorForm.addEventListener('submit', onCreatorSearch);
    el.creatorSource.addEventListener('change', () => {
      state.found = null;
      state.foundSeq += 1;
      renderCreators();
    });
    el.creatorSeenBtn.addEventListener('click', onMarkAllSeen);
    el.steamKey.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') saveSettings();
    });
    el.searchForm.addEventListener('submit', onSearch);
    el.results.addEventListener('scroll', maybeLoadMore);
    el.closeResults.addEventListener('click', () => {
      state.searchSeq += 1; // drop any page still on its way
      state.results = null;
      state.page = null;
      renderResults();
    });
    el.refreshBtn.addEventListener('click', onRefresh);
    el.markSeenBtn.addEventListener('click', onMarkAllSeen);
    el.searchMode.addEventListener('change', () => {
      // The open results were paged the other way: close them.
      state.searchSeq += 1;
      state.results = null;
      state.page = null;
      saveSettings({ searchMode: el.searchMode.value });
    });
    el.prevPage.addEventListener('click', () => onTurnPage(-1));
    el.nextPage.addEventListener('click', () => onTurnPage(1));
    el.followAll.addEventListener('click', onFollowAll);
    el.tableSort.addEventListener('change', () => {
      const key = el.tableSort.value;
      state.sort = { key, dir: TABLE_SORTS[key] };
      renderHead();
      renderTable();
      saveSettings({ tableSort: key });
    });
    el.removeStaleBtn.addEventListener('click', onRemoveStale);
    buildLooks();
    window.matchMedia('(prefers-color-scheme: light)').addEventListener('change', applyTheme);
    el.toTop.textContent = '↑';
    el.toTop.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));
    window.addEventListener('scroll', () => { el.toTop.hidden = window.scrollY < 400; }, { passive: true });
    el.backupBtn.addEventListener('click', async () => {
      try {
        const res = await window.api.exportBackup();
        if (res && !res.canceled) showStatus(t('export.saved', { path: res.path }));
      } catch (err) {
        showFailure();
      }
    });
    el.restoreBtn.addEventListener('click', () => onImport(
      () => window.api.importBackup(),
      (res) => t('backup.restored', { count: res.count }),
    ));
    el.nameFilter.addEventListener('input', () => {
      state.nameFilter = el.nameFilter.value.trim().toLowerCase();
      renderTable();
    });
    document.addEventListener('keydown', (e) => {
      const tag = document.activeElement && document.activeElement.tagName;
      const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (globalThis.ModTrackerPalette.isOpen()) globalThis.ModTrackerPalette.close();
        else globalThis.ModTrackerPalette.open(detailsUi, paletteItems());
      } else if (!typing && e.key === '/' && !globalThis.ModTrackerPalette.isOpen()) {
        e.preventDefault();
        (state.view === 'creators' ? el.creatorInput : el.searchInput).focus();
      } else if (e.key === 'Escape') {
        if (!el.resultsPanel.hidden) el.closeResults.click();
        else if (typing) document.activeElement.blur();
      }
    });
    el.updateAllBtn.addEventListener('click', onInstallAll);
    el.exportBtn.addEventListener('click', onExport);
    el.saveSettings.addEventListener('click', () => saveSettings());
    el.apiKey.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') saveSettings();
    });
    el.themeSelect.addEventListener('change', () => saveSettings({ theme: el.themeSelect.value }));
    el.autoRefresh.addEventListener('change', () => saveSettings({ autoRefresh: el.autoRefresh.checked }));
    el.settingsBtn.addEventListener('click', () => {
      const open = el.settingsPanel.hidden;
      el.settingsPanel.hidden = !open;
      el.settingsBtn.setAttribute('aria-expanded', String(open));
    });
    for (const btn of el.langGroup.querySelectorAll('.lang-btn')) {
      btn.addEventListener('click', () => {
        if (btn.dataset.lang !== lang()) saveSettings({ language: btn.dataset.lang });
      });
    }
    for (const btn of el.tabs.querySelectorAll('.tab')) {
      btn.addEventListener('click', () => {
        state.filter = btn.dataset.filter;
        renderStatic();
        renderTable();
      });
    }
    el.loaderSelect.addEventListener('change', () => {
      state.loaderFilter = el.loaderSelect.value;
      renderTable();
    });
    el.background.addEventListener('change', () => saveSettings({ background: el.background.checked }));
    el.checkHours.addEventListener('change', () => saveSettings({ checkHours: Number(el.checkHours.value) }));
    el.startWithWindows.addEventListener('change', () => saveSettings({ startWithWindows: el.startWithWindows.checked }));
    el.listSelect.addEventListener('change', () => {
      state.versionFilter = '';
      el.nameFilter.value = '';
      state.nameFilter = '';
      runListAction(() => window.api.setActiveList(el.listSelect.value));
    });
    el.newListBtn.addEventListener('click', () => {
      el.newListForm.hidden = !el.newListForm.hidden;
      if (!el.newListForm.hidden) el.newListName.focus();
    });
    el.createListBtn.addEventListener('click', onCreateList);
    el.newListName.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') onCreateList();
    });
    el.deleteListBtn.addEventListener('click', onDeleteList);
    el.exportListBtn.addEventListener('click', onExportList);
    el.importListBtn.addEventListener('click', () => onImport(
      () => window.api.importList(),
      (res) => t('import.list', { count: res.count }),
    ));
    el.importModsBtn.addEventListener('click', () => onImport(
      () => (onSteam() ? window.api.importWorkshop() : window.api.importMods()),
      (res) => t('import.mods', { found: res.found, total: res.total })
        + (res.unknown && res.unknown.length ? ` ${t('import.unknown', { names: res.unknown.slice(0, 5).join(', ') })}` : '')
        + (res.curseforgeError ? ` ${t('import.curseforgeFailed', { reason: errorText(res.curseforgeError) })}` : ''),
    ));
    el.versionSelect.addEventListener('change', () => {
      state.versionFilter = el.versionSelect.value;
      renderTable();
    });
  }

  async function init() {
    bind();
    render();
    // A background check changed the stored data.
    if (window.api.onChanged) window.api.onChanged(() => runListAction(() => window.api.getState()));
    setInterval(tickTimes, 60000);
    try {
      const data = await window.api.getState();
      const key = TABLE_SORTS[data.settings.tableSort] ? data.settings.tableSort : 'lastUpdate';
      state.sort = { key, dir: TABLE_SORTS[key] };
      applyData(data);
    } catch (err) {
      showFailure();
      return;
    }
    const anything = state.data.entries.length > 0 || state.data.creators.length > 0;
    if (state.data.settings.autoRefresh !== false && anything) onRefresh();
  }

  init();
})();
