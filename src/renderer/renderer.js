'use strict';

(function () {
  const { t: translate } = globalThis.ModTrackerI18n;
  const { relativeTime } = globalThis.ModTrackerRelativeTime;
  const { releaseForVersion, collectVersions, averageGapDays } = globalThis.ModTrackerInsights;

  const HISTORY_SHOWN = 10;
  const COLUMN_COUNT = 8;

  const state = {
    data: {
      settings: { language: 'en', curseforgeApiKey: '', theme: 'dark', autoRefresh: true },
      entries: [],
      lastCheckedAt: null,
    },
    filter: 'all',
    versionFilter: '',
    statusFilter: '',
    expanded: new Set(), // entry ids whose details row is open
    drafts: new Map(), // entry id -> unsaved {status, note}
    results: null, // null = nothing shown, array = hits, string = error code
    searchSeq: 0,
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
    results: $('results'),
    resultsMessage: $('results-message'),
    tabs: $('filter-tabs'),
    versionSelect: $('version-select'),
    statusSelect: $('status-select'),
    empty: $('empty'),
    tableWrap: $('table-wrap'),
    headRow: $('head-row'),
    rows: $('rows'),
    lastChecked: $('last-checked'),
    markSeenBtn: $('mark-seen-btn'),
    exportBtn: $('export-btn'),
    refreshBtn: $('refresh-btn'),
  };

  const lang = () => state.data.settings.language;
  const t = (key, params) => translate(lang(), key, params);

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

  function showStatus(message) {
    el.status.textContent = message;
    clearTimeout(state.statusTimer);
    if (message) {
      state.statusTimer = setTimeout(() => { el.status.textContent = ''; }, 6000);
    }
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

  function trackedKeys() {
    return new Set(state.data.entries.map((e) => `${e.source}:${e.projectId}`));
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

  function renderStatic() {
    document.documentElement.lang = lang();
    document.documentElement.dataset.theme = state.data.settings.theme === 'light' ? 'light' : 'dark';
    document.title = t('app.title');
    el.title.textContent = t('app.title');
    el.settingsBtn.textContent = t('settings.title');
    el.settingsTitle.textContent = t('settings.title');
    el.apiKeyLabel.textContent = t('settings.curseforgeKey');
    el.settingsHelp.textContent = t('settings.curseforgeHelp');
    el.saveSettings.textContent = t('settings.save');
    el.themeLabel.textContent = t('settings.theme');
    fillSelect(el.themeSelect, [['dark', t('theme.dark')], ['light', t('theme.light')]], state.data.settings.theme === 'light' ? 'light' : 'dark');
    el.autoRefreshLabel.textContent = t('settings.autoRefresh');
    el.autoRefresh.checked = state.data.settings.autoRefresh !== false;
    el.searchLabel.textContent = t('search.label');
    el.searchInput.placeholder = t('search.placeholder');
    el.searchBtn.textContent = t('search.button');
    fillSelect(
      el.sortSelect,
      ['relevance', 'downloads', 'popular', 'updated'].map((key) => [key, t(`sort.${key}`)]),
      el.sortSelect.value || 'relevance',
    );
    el.sortSelect.setAttribute('aria-label', t('sort.label'));
    el.kindSelect.setAttribute('aria-label', t('column.type'));
    el.sourceSelect.setAttribute('aria-label', t('column.source'));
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
    el.headRow.textContent = '';
    for (const key of ['name', 'type', 'source', 'lastUpdate', 'version', 'minecraft', 'channel']) {
      const th = h('th', null, t(`column.${key}`));
      th.scope = 'col';
      el.headRow.appendChild(th);
    }
    const emptyTh = h('th');
    emptyTh.scope = 'col';
    const sr = h('span', 'sr-only', t('row.remove'));
    emptyTh.appendChild(sr);
    el.headRow.appendChild(emptyTh);
    el.markSeenBtn.textContent = t('action.markAllSeen');
    el.exportBtn.textContent = t('action.export');
  }

  // The version list depends on the entries, so it is rebuilt with the table.
  function renderFilters() {
    const versions = collectVersions(state.data.entries);
    if (state.versionFilter && !versions.includes(state.versionFilter)) state.versionFilter = '';
    fillSelect(
      el.versionSelect,
      [['', t('filter.allVersions')], ...versions.map((v) => [v, v])],
      state.versionFilter,
    );
    el.versionSelect.setAttribute('aria-label', t('filter.version'));
    fillSelect(
      el.statusSelect,
      [['', t('filter.allStatuses')], ['queued', t('status.queued')], ['filmed', t('status.filmed')], ['none', t('status.none')]],
      state.statusFilter,
    );
    el.statusSelect.setAttribute('aria-label', t('filter.status'));
  }

  function renderResults() {
    el.results.textContent = '';
    el.resultsMessage.hidden = true;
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
    for (const r of state.results) {
      const li = h('li', 'result');
      li.appendChild(icon(r.iconUrl, r.name));
      const body = h('div', 'result-body');
      body.appendChild(h('div', 'result-name', r.name));
      const summary = r.summary || '';
      const downloads = Number.isFinite(r.downloads) ? `${t('details.downloads', { count: formatCount(r.downloads) })} · ` : '';
      body.appendChild(h('div', 'result-summary', downloads + summary));
      li.appendChild(body);
      li.appendChild(h('span', 'badge source', r.source === 'curseforge' ? 'CurseForge' : 'Modrinth'));
      const isTracked = tracked.has(`${r.source}:${r.projectId}`);
      const btn = h('button', isTracked ? '' : 'primary', isTracked ? t('search.tracked') : t('search.add'));
      btn.type = 'button';
      btn.disabled = isTracked;
      if (!isTracked) btn.addEventListener('click', () => onAdd(r, btn));
      li.appendChild(btn);
      el.results.appendChild(li);
    }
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
    const date = new Date(publishedAt);
    if (!Number.isNaN(date.getTime())) when.title = date.toLocaleString(lang());
    return when;
  }

  function channelBadge(channel) {
    const safe = ['release', 'beta', 'alpha'].includes(channel) ? channel : 'release';
    return h('span', `badge channel-${safe}`, t(`channel.${safe}`));
  }

  function draftOf(entry) {
    return state.drafts.get(entry.id) || { status: entry.status || 'none', note: entry.note || '' };
  }

  function renderDetails(entry) {
    const tr = h('tr', 'details-row');
    const td = h('td');
    td.colSpan = COLUMN_COUNT;
    const box = h('div', 'details');

    const meta = h('div', 'details-meta');
    const stats = entry.stats;
    if (stats && Number.isFinite(stats.downloads)) meta.appendChild(h('span', null, t('details.downloads', { count: formatCount(stats.downloads) })));
    if (stats && Number.isFinite(stats.followers)) meta.appendChild(h('span', null, t('details.followers', { count: formatCount(stats.followers) })));
    if (stats && Number.isFinite(stats.likes)) meta.appendChild(h('span', null, t('details.likes', { count: formatCount(stats.likes) })));
    const gap = averageGapDays(entry.history, HISTORY_SHOWN);
    if (gap !== null) meta.appendChild(h('span', null, t('details.avgGap', { days: (Math.round(gap * 10) / 10).toLocaleString(lang()) })));
    box.appendChild(meta);

    box.appendChild(h('h3', null, t('details.history')));
    const history = Array.isArray(entry.history) ? entry.history.slice(0, HISTORY_SHOWN) : [];
    if (history.length === 0) {
      box.appendChild(h('p', 'muted', t('details.noHistory')));
    } else {
      const list = h('ul', 'history');
      for (const r of history) {
        const li = h('li');
        li.appendChild(whenSpan(r.publishedAt));
        li.appendChild(h('span', 'version', r.versionName));
        li.appendChild(channelBadge(r.channel));
        li.appendChild(h('span', 'muted', (Array.isArray(r.gameVersions) ? r.gameVersions : []).slice(0, 4).join(', ')));
        list.appendChild(li);
      }
      box.appendChild(list);
    }
    if (entry.source === 'curseforge') box.appendChild(h('p', 'help', t('details.historyNote')));

    const form = h('div', 'note-form');
    const statusLabel = h('label', null, t('details.status'));
    const statusSelect = document.createElement('select');
    fillSelect(
      statusSelect,
      [['none', t('status.none')], ['queued', t('status.queued')], ['filmed', t('status.filmed')]],
      draftOf(entry).status,
    );
    statusLabel.appendChild(statusSelect);
    const noteLabel = h('label', 'note-label', t('details.note'));
    const note = document.createElement('textarea');
    note.rows = 2;
    note.maxLength = 1000;
    note.value = draftOf(entry).note;
    noteLabel.appendChild(note);
    const save = h('button', 'primary', t('details.save'));
    save.type = 'button';
    const remember = () => state.drafts.set(entry.id, { status: statusSelect.value, note: note.value });
    statusSelect.addEventListener('change', remember);
    note.addEventListener('input', remember);
    save.addEventListener('click', () => onSaveNote(entry.id, statusSelect.value, note.value));
    form.append(statusLabel, noteLabel, save);
    box.appendChild(form);

    td.appendChild(box);
    tr.appendChild(td);
    return tr;
  }

  function renderRow(entry, release) {
    const tr = document.createElement('tr');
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
    wrap.appendChild(h('span', 'entry-name', entry.name));
    if (entry.status && entry.status !== 'none') wrap.appendChild(h('span', `badge status-${entry.status}`, t(`status.${entry.status}`)));
    nameTd.appendChild(wrap);
    tr.appendChild(nameTd);

    tr.appendChild(h('td', null, t(`kind.${entry.kind}`)));
    tr.appendChild(h('td', null, entry.source === 'curseforge' ? 'CurseForge' : 'Modrinth'));

    const updTd = h('td', 'update-cell');
    if (release) {
      updTd.appendChild(whenSpan(release.publishedAt));
    } else if (!entry.error) {
      updTd.appendChild(h('span', 'muted', t('row.noReleases')));
    }
    if (entry.isNew) updTd.appendChild(h('span', 'badge new', t('row.new')));
    if (entry.error) {
      updTd.appendChild(h('span', 'badge error', errorText(entry.error)));
    }
    tr.appendChild(updTd);

    tr.appendChild(h('td', 'version', release ? release.versionName : ''));
    if (release) {
      tr.appendChild(minecraftCell(release));
    } else {
      tr.appendChild(h('td'));
    }
    const chTd = h('td');
    if (release) chTd.appendChild(channelBadge(release.channel));
    tr.appendChild(chTd);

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

  // Entries to show, each with the release the row displays: the newest one, or with a
  // Minecraft version selected, the newest one built for that version.
  function visibleRows() {
    const rows = [];
    for (const entry of state.data.entries) {
      if (state.filter !== 'all' && entry.kind !== state.filter) continue;
      if (state.statusFilter && (entry.status || 'none') !== state.statusFilter) continue;
      let release = entry.latest;
      if (state.versionFilter) {
        release = releaseForVersion(entry, state.versionFilter);
        if (!release) continue;
      }
      rows.push({ entry, release });
    }
    if (state.versionFilter) {
      rows.sort((a, b) => Date.parse(b.release.publishedAt) - Date.parse(a.release.publishedAt));
    }
    return rows;
  }

  function renderTable() {
    const entries = state.data.entries;
    renderFilters();
    el.rows.textContent = '';
    el.empty.textContent = t('empty.list');
    el.empty.hidden = entries.length > 0;
    el.tableWrap.hidden = entries.length === 0;
    for (const { entry, release } of visibleRows()) {
      el.rows.appendChild(renderRow(entry, release));
      if (state.expanded.has(entry.id)) el.rows.appendChild(renderDetails(entry));
    }
  }

  function renderFooter() {
    const at = state.data.lastCheckedAt;
    el.lastChecked.textContent = at
      ? t('refresh.lastChecked', { time: relativeTime(at, new Date(), lang()) })
      : t('refresh.never');
    el.refreshBtn.disabled = state.refreshing;
    el.refreshBtn.classList.toggle('busy', state.refreshing);
    el.refreshBtn.textContent = state.refreshing ? t('refresh.busy') : t('refresh.button');
    el.markSeenBtn.disabled = !state.data.entries.some((e) => e.isNew);
    el.exportBtn.disabled = state.data.entries.length === 0;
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
    renderFooter();
  }

  function applyData(data) {
    state.data = data;
    if (document.activeElement !== el.apiKey) el.apiKey.value = data.settings.curseforgeApiKey || '';
    render();
  }

  async function onSearch(event) {
    event.preventDefault();
    const query = el.searchInput.value.trim();
    const sort = el.sortSelect.value || 'relevance';
    // An empty box is allowed when a sort is chosen: it lists the top projects.
    if (!query && sort === 'relevance') return;
    const seq = ++state.searchSeq;
    try {
      const res = await window.api.search(query, el.kindSelect.value, el.sourceSelect.value, sort);
      if (seq !== state.searchSeq) return;
      state.results = res && res.error ? String(res.error) : (res && Array.isArray(res.results) ? res.results : []);
      renderResults();
    } catch (err) {
      if (seq !== state.searchSeq) return;
      state.results = 'UNKNOWN';
      renderResults();
    }
  }

  async function onAdd(result, btn) {
    btn.disabled = true;
    try {
      applyData(await window.api.addEntry(result));
    } catch (err) {
      btn.disabled = false;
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

  async function onSaveNote(id, status, note) {
    try {
      state.drafts.delete(id);
      applyData(await window.api.updateEntry(id, { status, note }));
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
        language: lang(),
        curseforgeApiKey: el.apiKey.value.trim(),
        theme: state.data.settings.theme,
        autoRefresh: state.data.settings.autoRefresh,
        ...overrides,
      }));
    } catch (err) {
      showFailure();
    }
  }

  function bind() {
    el.searchForm.addEventListener('submit', onSearch);
    el.refreshBtn.addEventListener('click', onRefresh);
    el.markSeenBtn.addEventListener('click', onMarkAllSeen);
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
    el.versionSelect.addEventListener('change', () => {
      state.versionFilter = el.versionSelect.value;
      renderTable();
    });
    el.statusSelect.addEventListener('change', () => {
      state.statusFilter = el.statusSelect.value;
      renderTable();
    });
  }

  async function init() {
    bind();
    render();
    setInterval(tickTimes, 60000);
    try {
      applyData(await window.api.getState());
    } catch (err) {
      showFailure();
      return;
    }
    if (state.data.settings.autoRefresh !== false && state.data.entries.length > 0) onRefresh();
  }

  init();
})();
