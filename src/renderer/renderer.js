'use strict';

(function () {
  const { t: translate } = globalThis.ModTrackerI18n;
  const { relativeTime } = globalThis.ModTrackerRelativeTime;

  const state = {
    data: { settings: { language: 'en', curseforgeApiKey: '' }, entries: [], lastCheckedAt: null },
    filter: 'all',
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
    searchForm: $('search-form'),
    searchLabel: $('search-label'),
    searchInput: $('search-input'),
    kindSelect: $('kind-select'),
    sourceSelect: $('source-select'),
    searchBtn: $('search-btn'),
    status: $('status'),
    resultsPanel: $('results-panel'),
    results: $('results'),
    resultsMessage: $('results-message'),
    tabs: $('filter-tabs'),
    empty: $('empty'),
    tableWrap: $('table-wrap'),
    headRow: $('head-row'),
    rows: $('rows'),
    lastChecked: $('last-checked'),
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

  function renderStatic() {
    document.documentElement.lang = lang();
    document.title = t('app.title');
    el.title.textContent = t('app.title');
    el.settingsBtn.textContent = t('settings.title');
    el.settingsTitle.textContent = t('settings.title');
    el.apiKeyLabel.textContent = t('settings.curseforgeKey');
    el.settingsHelp.textContent = t('settings.curseforgeHelp');
    el.saveSettings.textContent = t('settings.save');
    el.searchLabel.textContent = t('search.label');
    el.searchInput.placeholder = t('search.placeholder');
    el.searchBtn.textContent = t('search.button');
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
      body.appendChild(h('div', 'result-summary', r.summary || ''));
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

  function minecraftCell(latest) {
    const versions = Array.isArray(latest.gameVersions) ? latest.gameVersions : [];
    const shown = versions.slice(0, 3).join(', ');
    const extra = versions.length > 3 ? ` +${versions.length - 3}` : '';
    const td = h('td', 'mc', shown + extra);
    td.title = versions.join(', ');
    return td;
  }

  function renderRow(entry) {
    const tr = document.createElement('tr');

    const nameTd = h('td', 'name-cell');
    const wrap = h('div', 'name-wrap');
    wrap.appendChild(icon(entry.iconUrl, entry.name));
    wrap.appendChild(h('span', 'entry-name', entry.name));
    nameTd.appendChild(wrap);
    tr.appendChild(nameTd);

    tr.appendChild(h('td', null, t(`kind.${entry.kind}`)));
    tr.appendChild(h('td', null, entry.source === 'curseforge' ? 'CurseForge' : 'Modrinth'));

    const updTd = h('td', 'update-cell');
    const latest = entry.latest;
    if (latest) {
      const when = h('span', 'when', relativeTime(latest.publishedAt, new Date(), lang()));
      when.dataset.publishedAt = latest.publishedAt;
      const date = new Date(latest.publishedAt);
      if (!Number.isNaN(date.getTime())) when.title = date.toLocaleString(lang());
      updTd.appendChild(when);
    } else if (!entry.error) {
      updTd.appendChild(h('span', 'muted', t('row.noReleases')));
    }
    if (entry.error) {
      updTd.appendChild(h('span', 'badge error', errorText(entry.error)));
    }
    tr.appendChild(updTd);

    tr.appendChild(h('td', 'version', latest ? latest.versionName : ''));
    if (latest) {
      tr.appendChild(minecraftCell(latest));
    } else {
      tr.appendChild(h('td'));
    }
    const chTd = h('td');
    if (latest) {
      const channel = ['release', 'beta', 'alpha'].includes(latest.channel) ? latest.channel : 'release';
      chTd.appendChild(h('span', `badge channel-${channel}`, t(`channel.${channel}`)));
    }
    tr.appendChild(chTd);

    const actTd = h('td', 'actions');
    const rm = h('button', 'remove', '×');
    rm.type = 'button';
    rm.title = t('row.remove');
    rm.setAttribute('aria-label', `${t('row.remove')}: ${entry.name}`);
    rm.addEventListener('click', () => onRemove(entry.id));
    actTd.appendChild(rm);
    tr.appendChild(actTd);
    return tr;
  }

  function renderTable() {
    const entries = state.data.entries;
    el.rows.textContent = '';
    el.empty.textContent = t('empty.list');
    el.empty.hidden = entries.length > 0;
    el.tableWrap.hidden = entries.length === 0;
    for (const entry of entries) {
      if (state.filter !== 'all' && entry.kind !== state.filter) continue;
      el.rows.appendChild(renderRow(entry));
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
    if (!query) return;
    const seq = ++state.searchSeq;
    try {
      const res = await window.api.search(query, el.kindSelect.value, el.sourceSelect.value);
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
      applyData(await window.api.removeEntry(id));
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

  async function saveSettings(language) {
    try {
      applyData(await window.api.saveSettings({
        language,
        curseforgeApiKey: el.apiKey.value.trim(),
      }));
    } catch (err) {
      showFailure();
    }
  }

  function bind() {
    el.searchForm.addEventListener('submit', onSearch);
    el.refreshBtn.addEventListener('click', onRefresh);
    el.saveSettings.addEventListener('click', () => saveSettings(lang()));
    el.apiKey.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') saveSettings(lang());
    });
    el.settingsBtn.addEventListener('click', () => {
      const open = el.settingsPanel.hidden;
      el.settingsPanel.hidden = !open;
      el.settingsBtn.setAttribute('aria-expanded', String(open));
    });
    for (const btn of el.langGroup.querySelectorAll('.lang-btn')) {
      btn.addEventListener('click', () => {
        if (btn.dataset.lang !== lang()) saveSettings(btn.dataset.lang);
      });
    }
    for (const btn of el.tabs.querySelectorAll('.tab')) {
      btn.addEventListener('click', () => {
        state.filter = btn.dataset.filter;
        renderStatic();
        renderTable();
      });
    }
  }

  async function init() {
    bind();
    render();
    setInterval(tickTimes, 60000);
    try {
      applyData(await window.api.getState());
    } catch (err) {
      showFailure();
    }
  }

  init();
})();
