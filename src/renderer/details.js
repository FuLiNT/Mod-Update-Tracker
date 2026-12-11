'use strict';

// The expandable panel under a table row: stats, history with changelogs, dependencies,
// modpack contents, and the note field.
(function () {
  const { averageGapDays, availableUpdate, shortVersion } = globalThis.ModTrackerInsights;
  const HISTORY_SHOWN = 10;

  // Release dates as dots on a line: bunched dots are a busy stretch, gaps are quiet ones.
  function timeline(ui, entry) {
    if (ui.settings().charts === false || entry.source === 'steam') return null;
    const times = entry.history.map((r) => Date.parse(r.publishedAt)).filter(Number.isFinite).slice(0, 30);
    if (times.length < 2) return null;
    const width = 320;
    const min = Math.min(...times);
    const span = Math.max(...times) - min || 1;
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', `0 0 ${width} 26`);
    svg.setAttribute('class', 'timeline');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', ui.t('details.timeline', { count: times.length }));
    const line = document.createElementNS(NS, 'line');
    for (const [name, value] of [['x1', 4], ['x2', width - 4], ['y1', 13], ['y2', 13]]) line.setAttribute(name, String(value));
    svg.appendChild(line);
    times.forEach((time, i) => {
      const dot = document.createElementNS(NS, 'circle');
      dot.setAttribute('cx', String(4 + ((time - min) / span) * (width - 8)));
      dot.setAttribute('cy', '13');
      dot.setAttribute('r', i === 0 ? '5' : '3.5');
      dot.setAttribute('class', i === 0 ? 'dot latest' : 'dot');
      svg.appendChild(dot);
    });
    const wrap = ui.h('div', 'timeline-wrap');
    wrap.append(svg, ui.h('span', 'muted', ui.t('details.timeline', { count: times.length })));
    return wrap;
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
    box.appendChild(meta);
    const chart = timeline(ui, entry);
    if (chart) box.appendChild(chart);

    if (update) {
      if (entry.installed.dir && entry.installed.file) {
        const busy = state.installing === entry.id;
        const label = busy ? t('details.installing') : t('details.install', { version: shortVersion(update.versionName) });
        const install = button(label, () => ui.install(entry), 'copy primary');
        install.disabled = state.installing !== null;
        box.appendChild(install);
      } else {
        box.appendChild(h('p', 'help', t('details.reimport')));
      }
    }
    if (entry.installed && entry.installed.backup && entry.installed.previous) {
      const undo = button(t('details.restore', { version: shortVersion(entry.installed.previous.versionName) }), () => ui.restore(entry), 'copy');
      undo.disabled = state.installing !== null;
      box.appendChild(undo);
    }
    if (entry.kind === 'modpack' && entry.latest && entry.latest.id) {
      const prism = button(t('details.prism', { version: shortVersion(entry.latest.versionName) }), () => ui.prism(entry), 'copy primary');
      prism.disabled = state.installing !== null;
      box.appendChild(prism);
    }

    // Steam only tells when an item last changed, so there is no history to list.
    const steam = entry.source === 'steam';
    if (!steam) box.appendChild(h('h3', null, t('details.history')));
    const history = steam ? [] : entry.history.slice(0, HISTORY_SHOWN);
    if (steam) {
      box.appendChild(h('p', 'help', t('details.steamNotes')));
    } else if (history.length === 0) {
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

    if (entry.kind === 'modpack' && (entry.source === 'modrinth' || steam)) {
      box.appendChild(h('h3', null, t('details.contents')));
      const key = `pack:${entry.id}`;
      const pack = state.extra.get(key);
      if (!pack) {
        box.appendChild(button(t('details.showContents'), () => load(key, () => window.api.getContents(entry.id)), 'copy'));
      } else if (pack.loading || pack.error) {
        box.appendChild(h('p', 'muted', pack.loading ? t('details.loading') : ui.errorText(pack.error)));
      } else if (steam) {
        const have = ui.trackedKeys();
        const missing = pack.items.filter((d) => !have.has(`${d.source}:${d.projectId}`));
        box.appendChild(h('p', 'muted', t('details.contentsCount', { count: pack.items.length })));
        if (missing.length) {
          box.appendChild(button(t('search.followAll', { count: Math.min(missing.length, 50) }), () => ui.addMany(missing.slice(0, 50)), 'copy primary'));
        }
        const list = h('ul', 'history');
        for (const d of pack.items) {
          const li = h('li');
          li.appendChild(ui.whenSpan(d.publishedAt));
          li.appendChild(h('span', null, d.name));
          if (have.has(`${d.source}:${d.projectId}`)) li.appendChild(h('span', 'badge', t('search.tracked')));
          else li.appendChild(button(t('search.add'), () => ui.add(d), 'small primary'));
          list.appendChild(li);
        }
        box.appendChild(list);
      } else {
        const all = pack.names.concat(pack.files);
        box.appendChild(h('p', 'muted', t('details.contentsCount', { count: all.length })));
        box.appendChild(h('p', 'contents', all.join(' · ')));
      }
    }

    box.appendChild(globalThis.ModTrackerCreators.followBox(ui, entry.source, entry.projectId));

    const form = h('div', 'note-form');
    const noteLabel = h('label', 'note-label', t('details.note'));
    const note = document.createElement('textarea');
    note.rows = 2;
    note.maxLength = 1000;
    note.value = state.drafts.has(entry.id) ? state.drafts.get(entry.id) : entry.note || '';
    note.addEventListener('input', () => state.drafts.set(entry.id, note.value));
    noteLabel.appendChild(note);
    form.append(noteLabel, button(t('details.save'), () => ui.saveNote(entry.id, note.value), 'primary'));
    box.appendChild(form);

    return box;
  }

  globalThis.ModTrackerDetails = { build };
})();
