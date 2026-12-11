'use strict';

// The Activity view: what was released lately across the open list, and how busy each week was.
(function () {
  const DAY = 86400000;
  const WEEKS = 12;
  const MAX_SHOWN = 100;
  const FEED_DAYS = 60;

  // Every release of every entry, newest first. An entry without history shows its latest.
  function releases(entries) {
    const out = [];
    for (const entry of entries) {
      const list = entry.history && entry.history.length ? entry.history : (entry.latest ? [entry.latest] : []);
      for (const release of list) {
        const time = Date.parse(release.publishedAt);
        if (Number.isFinite(time)) out.push({ entry, release, time });
      }
    }
    return out.sort((a, b) => b.time - a.time);
  }

  // Releases per week, oldest first; the last bar is the week that holds `now`.
  function perWeek(items, now) {
    const counts = new Array(WEEKS).fill(0);
    for (const { time } of items) {
      const ago = Math.floor((now - time) / (7 * DAY));
      if (ago >= 0 && ago < WEEKS) counts[WEEKS - 1 - ago] += 1;
    }
    return counts;
  }

  const dayKey = (time) => {
    const d = new Date(time);
    return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
  };

  function dayTitle(ui, time, now) {
    if (dayKey(time) === dayKey(now)) return ui.t('activity.today');
    if (dayKey(time) === dayKey(now - DAY)) return ui.t('activity.yesterday');
    return new Date(time).toLocaleDateString(ui.lang(), { weekday: 'long', day: 'numeric', month: 'long' });
  }

  function chart(ui, counts) {
    const box = ui.h('div', 'week-chart');
    const top = Math.max(1, ...counts);
    counts.forEach((count, i) => {
      const col = ui.h('div', 'week');
      const bar = ui.h('span', i === counts.length - 1 ? 'week-bar current' : 'week-bar');
      bar.style.height = `${count ? Math.max(6, Math.round((count / top) * 100)) : 2}%`;
      col.title = ui.t('activity.weekTitle', { count });
      col.appendChild(bar);
      col.appendChild(ui.h('span', 'week-count', count ? String(count) : ''));
      box.appendChild(col);
    });
    return box;
  }

  function view(ui, parts) {
    const now = Date.now();
    const entries = ui.entries();
    const items = releases(entries);
    parts.root.textContent = '';
    if (entries.length === 0 || items.length === 0) {
      parts.root.appendChild(ui.h('p', 'empty', ui.t('activity.empty')));
      return;
    }
    const recent = items.filter((i) => now - i.time <= FEED_DAYS * DAY);
    parts.root.appendChild(ui.h('h3', 'activity-title', ui.t('activity.weeks', { count: WEEKS })));
    if (ui.settings().charts !== false) parts.root.appendChild(chart(ui, perWeek(items, now)));
    parts.root.appendChild(ui.h('h3', 'activity-title', ui.t('activity.recent', { days: FEED_DAYS })));
    if (recent.length === 0) {
      parts.root.appendChild(ui.h('p', 'muted', ui.t('activity.quiet', { days: FEED_DAYS })));
      return;
    }
    let lastDay = '';
    let list = null;
    for (const { entry, release, time } of recent.slice(0, MAX_SHOWN)) {
      const key = dayKey(time);
      if (key !== lastDay) {
        lastDay = key;
        parts.root.appendChild(ui.h('h4', 'activity-day', dayTitle(ui, time, now)));
        list = ui.h('ul', 'activity-list');
        parts.root.appendChild(list);
      }
      const li = ui.h('li', 'activity-item');
      li.appendChild(ui.icon(entry.iconUrl, entry.name));
      const text = ui.h('div', 'activity-text');
      text.appendChild(ui.h('span', 'entry-name', entry.name));
      text.appendChild(ui.h('span', 'entry-meta', release.versionName || ''));
      li.appendChild(text);
      if (release.channel) li.appendChild(ui.channelBadge(release.channel));
      li.appendChild(ui.h('span', 'muted', new Date(time).toLocaleTimeString(ui.lang(), { hour: '2-digit', minute: '2-digit' })));
      list.appendChild(li);
    }
    if (recent.length > MAX_SHOWN) parts.root.appendChild(ui.h('p', 'muted', ui.t('activity.more', { count: recent.length - MAX_SHOWN })));
  }

  const api = { releases, perWeek, view };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else globalThis.ModTrackerActivity = api;
})();
