'use strict';

// Following creators: the buttons beside a project, and the Creators view.
(function () {
  const SHOWN = 5; // projects listed per creator until "show all"

  const button = (ui, label, onClick, className) => {
    const b = ui.h('button', className || '', label);
    b.type = 'button';
    b.addEventListener('click', onClick);
    return b;
  };

  function isFollowed(ui, c) {
    const id = `${ui.game()}:${c.source}:${c.creatorId}`;
    return ui.state.data.creators.some((known) => known.id === id);
  }

  // One person found: a follow button, or a mark that they already are followed.
  function candidate(ui, c) {
    if (isFollowed(ui, c)) return ui.h('span', 'badge', ui.t('creator.following', { name: c.name }));
    const b = button(ui, ui.t('creator.followName', { name: c.name }), () => {
      b.disabled = true;
      ui.follow(c);
    }, 'small primary');
    return b;
  }

  /**
   * "Follow creator" under a project: asks who is behind it, then offers each of them.
   * @returns {HTMLElement}
   */
  function followBox(ui, source, projectId) {
    const box = ui.h('div', 'follow-box');
    const key = `who:${source}:${projectId}`;
    const who = ui.state.extra.get(key);
    if (!who || who.error) {
      box.appendChild(button(ui, ui.t('creator.follow'), async () => {
        ui.state.extra.set(key, { loading: true });
        ui.rerender();
        let result;
        try {
          result = await window.api.findCreators(source, projectId);
        } catch (err) {
          result = { error: 'UNKNOWN' };
        }
        ui.state.extra.set(key, result);
        ui.rerender();
      }, 'small'));
      if (who) box.appendChild(ui.h('span', 'error-text', ui.errorText(who.error)));
    } else if (who.loading) {
      box.appendChild(ui.h('span', 'muted', ui.t('details.loading')));
    } else if (!who.items.length) {
      box.appendChild(ui.h('span', 'muted', ui.t('creator.none')));
    } else {
      for (const c of who.items) box.appendChild(candidate(ui, c));
    }
    return box;
  }

  function renderFound(ui, list, message) {
    const found = ui.state.found;
    list.textContent = '';
    message.hidden = true;
    if (!found) return;
    const say = (text, error) => {
      message.textContent = text;
      message.className = error ? 'help error-text' : 'help';
      message.hidden = false;
    };
    if (found.loading) say(ui.t('details.loading'));
    else if (found.error) say(ui.errorText(found.error), true);
    else if (!found.items.length) say(ui.t('creator.none'));
    else {
      for (const c of found.items) {
        const li = ui.h('li', 'result');
        li.appendChild(ui.icon(c.iconUrl, c.name));
        const body = ui.h('div', 'result-body');
        body.appendChild(ui.h('div', 'result-name', c.name));
        li.append(body, candidate(ui, c));
        list.appendChild(li);
      }
    }
  }

  function projectRow(ui, creator, project, tracked) {
    const li = ui.h('li', project.flag ? 'result flagged' : 'result');
    li.appendChild(ui.icon(project.iconUrl, project.name));
    const body = ui.h('div', 'result-body');
    body.appendChild(ui.h('div', 'result-name', project.name));
    const meta = ui.h('div', 'entry-meta', `${ui.t(`kind.${project.kind}`)} · `);
    meta.appendChild(ui.whenSpan(project.updatedAt));
    body.appendChild(meta);
    li.appendChild(body);
    if (project.flag) li.appendChild(ui.h('span', 'badge new', ui.t(project.flag === 'new' ? 'row.new' : 'creator.updated')));
    const key = `${creator.source}:${project.projectId}`;
    if (tracked.has(key)) {
      li.appendChild(ui.h('span', 'badge', ui.t('search.tracked')));
    } else {
      const { projectId, name, kind, iconUrl } = project;
      li.appendChild(button(ui, ui.t('creator.addToList'), () => ui.add({ source: creator.source, projectId, name, kind, iconUrl }), 'small'));
    }
    const link = button(ui, '↗', () => ui.open(project.url), 'link');
    link.title = ui.t('row.open');
    link.setAttribute('aria-label', `${ui.t('row.open')}: ${project.name}`);
    link.disabled = !project.url;
    li.appendChild(link);
    return li;
  }

  function creatorPanel(ui, creator, tracked) {
    const panel = ui.h('section', 'panel creator');
    const head = ui.h('div', 'creator-head');
    head.appendChild(ui.icon(creator.iconUrl, creator.name));
    const title = ui.h('div', 'entry-title');
    title.appendChild(ui.h('span', 'entry-name', creator.name));
    title.appendChild(ui.h('span', 'entry-meta', ui.sourceName(creator.source)));
    head.appendChild(title);
    if (creator.error) head.appendChild(ui.h('span', 'badge error', ui.errorText(creator.error)));
    head.appendChild(ui.h('span', 'spacer'));
    head.appendChild(button(ui, ui.t('creator.unfollow'), () => ui.unfollow(creator), 'small'));
    panel.appendChild(head);

    if (!creator.projects.length) {
      panel.appendChild(ui.h('p', 'muted', ui.t('creator.noProjects')));
      return panel;
    }
    const all = ui.state.openCreators.has(creator.id);
    // Anything flagged is shown even while the list is folded.
    const shown = creator.projects.filter((p, i) => all || i < SHOWN || p.flag);
    const list = ui.h('ul', 'creator-projects');
    for (const project of shown) list.appendChild(projectRow(ui, creator, project, tracked));
    panel.appendChild(list);
    if (all || shown.length < creator.projects.length) {
      panel.appendChild(button(ui, all ? ui.t('creator.showLess') : ui.t('creator.showAll', { count: creator.projects.length }), () => {
        if (all) ui.state.openCreators.delete(creator.id);
        else ui.state.openCreators.add(creator.id);
        ui.rerender();
      }, 'small'));
    }
    return panel;
  }

  /**
   * Fill the Creators view of the current game.
   * @param {object} ui helpers and actions from renderer.js
   * @param {{found: HTMLElement, message: HTMLElement, followed: HTMLElement, empty: HTMLElement}} el
   */
  function view(ui, el) {
    renderFound(ui, el.found, el.message);
    const mine = ui.state.data.creators.filter((c) => c.game === ui.game());
    el.empty.hidden = mine.length > 0;
    el.empty.textContent = ui.t('creator.empty');
    el.followed.textContent = '';
    const tracked = ui.trackedKeys();
    for (const creator of mine) el.followed.appendChild(creatorPanel(ui, creator, tracked));
  }

  globalThis.ModTrackerCreators = { followBox, view };
})();
