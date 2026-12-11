'use strict';

// The command palette: type a few letters, jump to a game, list, view, mod or action.
(function () {
  const SHOWN = 12;

  const fold = (s) => String(s).toLowerCase().replace(/ı/g, 'i').normalize('NFD').replace(/[̀-ͯ]/g, '');

  /**
   * How well `query` matches `text`: -1 for no match, higher is better. Letters must appear
   * in order; a start of the text or of a word, and letters in a row, score more.
   */
  function score(query, text) {
    const q = fold(query).replace(/\s+/g, '');
    const s = fold(text);
    if (!q) return 0;
    // Greedy from each place the first letter occurs; the best run wins.
    let best = -1;
    for (let start = s.indexOf(q[0]); start !== -1; start = s.indexOf(q[0], start + 1)) {
      let at = start;
      let total = 0;
      let streak = 0;
      let ok = true;
      for (const ch of q) {
        const found = s.indexOf(ch, at);
        if (found === -1) { ok = false; break; }
        const wordStart = found === 0 || /[\s\-_:.]/.test(s[found - 1]);
        streak = found === at && total > 0 ? streak + 1 : 0;
        total += 1 + (wordStart ? 3 : 0) + streak * 2 - Math.min(found - at, 5) * 0.2;
        at = found + 1;
      }
      if (!ok) break; // a later start cannot match either
      best = Math.max(best, total);
    }
    return best < 0 ? -1 : best - s.length * 0.01;
  }

  function rank(items, query) {
    return items
      .map((item) => ({ item, s: score(query, item.label) }))
      .filter((r) => r.s >= 0)
      .sort((a, b) => b.s - a.s)
      .map((r) => r.item);
  }

  let box = null;

  function close() {
    if (!box) return;
    box.remove();
    box = null;
  }

  function open(ui, items) {
    close();
    box = ui.h('div', 'palette-backdrop');
    const dialog = ui.h('div', 'palette');
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-label', ui.t('palette.title'));
    const input = document.createElement('input');
    input.type = 'search';
    input.autocomplete = 'off';
    input.placeholder = ui.t('palette.placeholder');
    input.setAttribute('aria-label', ui.t('palette.title'));
    const list = ui.h('ul', 'palette-list');
    list.setAttribute('role', 'listbox');
    dialog.append(input, list);
    box.appendChild(dialog);
    document.body.appendChild(box);

    let shown = [];
    let active = 0;
    const draw = () => {
      shown = rank(items, input.value).slice(0, SHOWN);
      active = Math.min(active, Math.max(0, shown.length - 1));
      list.textContent = '';
      if (shown.length === 0) list.appendChild(ui.h('li', 'palette-empty', ui.t('palette.none')));
      shown.forEach((item, i) => {
        const li = ui.h('li', i === active ? 'palette-item active' : 'palette-item');
        li.setAttribute('role', 'option');
        li.setAttribute('aria-selected', String(i === active));
        li.appendChild(ui.h('span', 'palette-kind', item.kind));
        li.appendChild(ui.h('span', 'palette-label', item.label));
        if (item.hint) li.appendChild(ui.h('span', 'muted', item.hint));
        li.addEventListener('mousemove', () => { if (active !== i) { active = i; draw(); } });
        li.addEventListener('click', () => choose(item));
        list.appendChild(li);
      });
    };
    const choose = (item) => {
      close();
      item.run();
    };
    input.addEventListener('input', () => { active = 0; draw(); });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); active = Math.min(active + 1, shown.length - 1); draw(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); active = Math.max(active - 1, 0); draw(); }
      else if (e.key === 'Enter' && shown[active]) { e.preventDefault(); choose(shown[active]); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    });
    box.addEventListener('mousedown', (e) => { if (e.target === box) close(); });
    draw();
    input.focus();
  }

  const api = { score, rank, open, close, isOpen: () => box !== null };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else globalThis.ModTrackerPalette = api;
})();
