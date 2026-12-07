'use strict';

// The expandable panel under a table row: stats, history with changelogs, dependencies,
// modpack contents, and the status/note form.
(function () {
  const { averageGapDays, availableUpdate, releasesSince } = globalThis.ModTrackerInsights;
  const HISTORY_SHOWN = 10;

  // Text copied for a video description or a message.
  function summaryText(t, entry) {
    const r = entry.latest;
    const lines = [entry.name];
    if (r) {
      lines.push(`${t('column.version')}: ${r.versionName}`);
      if (r.gameVersions.length) lines.push(`Minecraft: ${r.gameVersions.join(', ')}`);
      if (r.loaders && r.loaders.length) lines.push(`${t('filter.loader')}: ${r.loaders.join(', ')}`);
      lines.push(`${t('column.lastUpdate')}: ${new Date(r.publishedAt).toISOString().slice(0, 10)}`);
    }
    if (entry.url) lines.push(entry.url);
    return lines.join('\n');
  }

  /**
   * @param {object} ui helpers and actions from renderer.js
   * @param {object} entry
   * @returns {HTMLElement}
   */
  function build(ui, entry) {
    const { t, h, state } = ui;
    const box = h('div', 'details');

    const button = (label, onClick, className) => {
      const b = h('button', className || '', label);
      b.type = 'button';
      b.addEventListener('click', onClick);
      return b;
    };

    // Lazily loaded sections keep their result in state.extra, so re-renders keep them.
    const load = async (key, fetcher) => {
      state.extra.set(key, { loading: true });
      ui.rerender();
      let result;
      try {
        result = await fetcher();
      } catch (err) {
        result = { error: 'UNKNOWN' };
      }
      state.extra.set(key, result);
      ui.rerender();
    };

    const meta = h('div', 'details-meta');
    const stats = entry.stats;
    for (const [field, key] of [['downloads', 'details.downloads'], ['followers', 'details.followers'], ['likes', 'details.likes']]) {
      if (stats && Number.isFinite(stats[field])) meta.appendChild(h('span', null, t(key, { count: ui.formatCount(stats[field]) })));
    }
    const gap = averageGapDays(entry.history, HISTORY_SHOWN);
    if (gap !== null) {
      meta.appendChild(h('span', null, t('details.avgGap', { days: (Math.round(gap * 10) / 10).toLocaleString(ui.lang()) })));
    }
    if (entry.installed) meta.appendChild(h('span', null, t('details.installed', { version: entry.installed.versionName })));
    const update = availableUpdate(entry);
    if (update) meta.appendChild(h('span', 'accent', t('details.updateTo', { version: update.versionName })));
    if (entry.filmedAt) {
      meta.appendChild(h('span', null, t('details.sinceFilmed', { count: releasesSince(entry, entry.filmedAt) })));
    }
    box.appendChild(meta);

    box.appendChild(button(t('details.copy'), () => ui.copy(summaryText(t, entry)), 'copy'));

    box.appendChild(h('h3', null, t('details.history')));
    const history = entry.history.slice(0, HISTORY_SHOWN);
    if (history.length === 0) {
      box.appendChild(h('p', 'muted', t('details.noHistory')));
    } else {
      const list = h('ul', 'history');
      for (const r of history) {
        const li = h('li');
        li.appendChild(ui.whenSpan(r.publishedAt));
        li.appendChild(h('span', 'version', r.versionName));
        li.appendChild(ui.channelBadge(r.channel));
        li.appendChild(h('span', 'muted', [r.gameVersions.slice(0, 4).join(', '), (r.loaders || []).join(', ')].filter(Boolean).join(' · ')));
        if (r.id) {
          const key = `log:${entry.id}:${r.id}`;
          const log = state.extra.get(key);
          li.appendChild(button(t(log ? 'details.hideNotes' : 'details.notes'), () => {
            if (log) {
              state.extra.delete(key);
              ui.rerender();
            } else {
              load(key, () => window.api.getChangelog(entry.id, r.id));
            }
          }, 'small'));
          if (log) {
            let text;
            if (log.loading) text = t('details.loading');
            else if (log.error) text = ui.errorText(log.error);
            else text = log.text || t('details.noNotes');
            li.appendChild(h('pre', 'changelog', text));
          }
        }
        list.appendChild(li);
      }
      box.appendChild(list);
    }
    if (entry.source === 'curseforge') box.appendChild(h('p', 'help', t('details.historyNote')));

    if (entry.latest && entry.latest.requires && entry.latest.requires.length) {
      box.appendChild(h('h3', null, t('details.dependencies')));
      const key = `deps:${entry.id}`;
      const deps = state.extra.get(key);
      if (!deps) {
        box.appendChild(button(t('details.show', { count: entry.latest.requires.length }), () => load(key, () => window.api.getDependencies(entry.id)), 'copy'));
      } else if (deps.loading || deps.error) {
        box.appendChild(h('p', 'muted', deps.loading ? t('details.loading') : ui.errorText(deps.error)));
      } else {
        const list = h('ul', 'history');
        const have = ui.trackedKeys();
        for (const d of deps.items) {
          const li = h('li');
          li.appendChild(h('span', null, d.name));
          if (have.has(`${d.source}:${d.projectId}`)) li.appendChild(h('span', 'badge', t('search.tracked')));
          else li.appendChild(button(t('search.add'), () => ui.add(d), 'small primary'));
          list.appendChild(li);
        }
        box.appendChild(list);
      }
    }

    if (entry.source === 'modrinth' && entry.kind === 'modpack') {
      box.appendChild(h('h3', null, t('details.contents')));
      const key = `pack:${entry.id}`;
      const pack = state.extra.get(key);
      if (!pack) {
        box.appendChild(button(t('details.showContents'), () => load(key, () => window.api.getContents(entry.id)), 'copy'));
      } else if (pack.loading || pack.error) {
        box.appendChild(h('p', 'muted', pack.loading ? t('details.loading') : ui.errorText(pack.error)));
      } else {
        const all = pack.names.concat(pack.files);
        box.appendChild(h('p', 'muted', t('details.contentsCount', { count: all.length })));
        box.appendChild(h('p', 'contents', all.join(' · ')));
      }
    }

    const draft = () => state.drafts.get(entry.id) || { status: entry.status || 'none', note: entry.note || '' };
    const form = h('div', 'note-form');
    const statusLabel = h('label', null, t('details.status'));
    const statusSelect = document.createElement('select');
    ui.fillSelect(
      statusSelect,
      [['none', t('status.none')], ['queued', t('status.queued')], ['filmed', t('status.filmed')]],
      draft().status,
    );
    statusLabel.appendChild(statusSelect);
    const noteLabel = h('label', 'note-label', t('details.note'));
    const note = document.createElement('textarea');
    note.rows = 2;
    note.maxLength = 1000;
    note.value = draft().note;
    noteLabel.appendChild(note);
    const remember = () => state.drafts.set(entry.id, { status: statusSelect.value, note: note.value });
    statusSelect.addEventListener('change', remember);
    note.addEventListener('input', remember);
    form.append(statusLabel, noteLabel, button(t('details.save'), () => ui.saveNote(entry.id, statusSelect.value, note.value), 'primary'));
    box.appendChild(form);

    return box;
  }

  globalThis.ModTrackerDetails = { build, summaryText };
})();
