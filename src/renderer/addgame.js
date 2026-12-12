'use strict';

// The "Add game" panel: find a game, add it, or remove one added earlier.
(function () {
  let parts = null; // the panel's elements, built once
  let found = null; // {loading} | {error} | {games}
  let seq = 0;

  function build(ui, root) {
    const title = ui.h('h2', 'panel-title');
    const form = ui.h('form', 'row');
    const input = document.createElement('input');
    input.type = 'search';
    input.autocomplete = 'off';
    input.className = 'grow';
    const submit = ui.h('button', 'primary');
    submit.type = 'submit';
    form.append(input, submit);
    const help = ui.h('p', 'muted');
    const message = ui.h('p', 'muted');
    const results = ui.h('ul', 'game-results');
    const addedTitle = ui.h('h3', 'activity-title');
    const added = ui.h('ul', 'game-results');
    root.append(title, form, help, message, results, addedTitle, added);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const query = input.value.trim();
      if (!query) return;
      const mine = ++seq;
      found = { loading: true };
      view(ui, root);
      let res;
      try {
        res = await window.api.findGames(query);
      } catch (err) {
        res = { error: 'UNKNOWN' };
      }
      if (mine !== seq) return; // a newer search is on its way
      found = res;
      view(ui, root);
    });
    return { title, input, submit, help, message, results, addedTitle, added };
  }

  function row(ui, game, buttonText, className, onClick) {
    const li = ui.h('li', 'game-result');
    li.appendChild(ui.icon(game.iconUrl, game.name));
    li.appendChild(ui.h('span', 'entry-name', game.name));
    li.appendChild(ui.h('span', 'badge', ui.sourceName(game.source || game.sources[0])));
    const button = ui.h('button', className, buttonText);
    button.type = 'button';
    button.addEventListener('click', () => {
      button.disabled = true;
      onClick();
    });
    li.appendChild(button);
    return li;
  }

  function view(ui, root) {
    if (!parts) parts = build(ui, root);
    parts.title.textContent = ui.t('addGame.title');
    parts.input.placeholder = ui.t('addGame.placeholder');
    parts.input.setAttribute('aria-label', ui.t('addGame.placeholder'));
    parts.submit.textContent = ui.t('search.button');
    parts.help.textContent = ui.t('addGame.help');
    parts.results.textContent = '';
    let message = '';
    if (found && found.loading) message = ui.t('addGame.searching');
    else if (found && found.error) message = ui.errorText(found.error);
    else if (found && found.games.length === 0) message = ui.t('addGame.none');
    parts.message.textContent = message;
    parts.message.hidden = !message;
    for (const game of (found && found.games) || []) {
      parts.results.appendChild(row(ui, game, ui.t('addGame.add'), 'primary', () => ui.addGame(game)));
    }
    const mine = ui.state.data.games || [];
    parts.addedTitle.hidden = mine.length === 0;
    parts.addedTitle.textContent = ui.t('addGame.added');
    parts.added.textContent = '';
    for (const game of mine) {
      parts.added.appendChild(row(ui, game, ui.t('addGame.remove'), '', () => ui.removeGame(game)));
    }
  }

  function focus() {
    if (parts) parts.input.focus();
  }

  globalThis.ModTrackerAddGame = { view, focus };
})();
