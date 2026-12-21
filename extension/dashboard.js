(() => {
  const { rules, element, button, getSettings, change, requestAccess, perform, observeSettings } = globalThis.HiveBindUI;
  const sites = document.getElementById('site-list');
  const presets = document.getElementById('presets');
  const searchHosts = document.getElementById('search-hosts');
  const feedback = document.getElementById('feedback');
  let revision = 0;

  document.getElementById('built-in-engines').textContent = rules.SEARCH_ENGINES.map(engine => engine.name).join(', ');

  function apply(action, control) {
    return perform(() => change(action), feedback, control);
  }

  function toggle(site, type, label, checked) {
    const input = element('input', { type: 'checkbox', checked: checked ? '' : null });
    input.dataset.focus = `${site.id}/${type}`;
    input.addEventListener('change', async () => {
      const result = await apply({ type, siteId: site.id, enabled: input.checked }, input);
      if (!result) input.checked = checked;
    });
    return element('label', { class: 'toggle' }, input, label);
  }

  function exceptionForm(site, kind, label, placeholder) {
    const input = element('input', { type: kind === 'page' ? 'url' : 'text', required: '', placeholder });
    const submit = element('button', { type: 'submit' }, 'Allow');
    const form = element('form', { class: 'input-row' }, element('label', {}, label, input), submit);
    form.addEventListener('submit', async event => {
      event.preventDefault();
      const result = await apply({ type: 'add-exception', siteId: site.id, kind, value: input.value }, submit);
      if (result) input.value = '';
    });
    return form;
  }

  function item(text, label, remove) {
    const control = button('Remove', remove, 'quiet');
    control.setAttribute('aria-label', label);
    return element('li', {}, element('span', { class: 'breakable' }, text), control);
  }

  function siteCard(site, open) {
    const heading = element('h2', {}, site.name);
    const hostLine = site.hosts.join(', ');
    const headingGroup = element('div', {}, heading, site.name === hostLine ? '' : element('p', { class: 'muted' }, hostLine));
    const removeSite = button('Remove site', event => {
      if (window.confirm(`Remove the block and saved exceptions for ${site.name}?`)) {
        apply({ type: 'remove-site', siteId: site.id }, event.currentTarget);
      }
    }, 'quiet');
    removeSite.setAttribute('aria-label', `Remove ${site.name} site block`);

    const article = element('article', { class: 'panel site-card' },
      element('div', { class: 'card-heading' }, headingGroup, removeSite),
      element('div', { class: 'toggles' },
        toggle(site, 'set-enabled', 'Block is on', site.enabled),
        toggle(site, 'set-search', 'Allow arrivals from search', site.allowSearch),
      ),
    );

    if (!site.access) article.append(element('div', { class: 'access-note' },
      'Browser access is needed to apply this block.',
      button('Restore access', event => perform(
        () => requestAccess(site, { type: 'restore-access', siteId: site.id }), feedback, event.currentTarget,
      )),
    ));

    const exceptions = element('details', { class: 'exceptions', 'data-site': site.id, open: open ? '' : null },
      element('summary', {}, `Exceptions (${site.exceptions.length})`),
    );
    if (site.exceptions.length) {
      const list = element('ul', { class: 'items' });
      for (const { kind, value } of site.exceptions) {
        const label = kind === 'subreddit' ? `r/${value}` : value;
        list.append(item(label, `Remove exception for ${label}`, event => apply({
          type: 'remove-exception', siteId: site.id, kind, value,
        }, event.currentTarget)));
      }
      exceptions.append(list);
    }
    exceptions.append(exceptionForm(site, 'page', 'Page URL', `https://${site.hosts[0]}/…`));
    if (site.id === 'reddit.com') exceptions.append(exceptionForm(site, 'subreddit', 'Subreddit', 'r/community'));
    article.append(exceptions);
    return article;
  }

  async function render() {
    const request = ++revision;
    const settings = await getSettings();
    if (request !== revision) return;

    const open = new Set(Array.from(sites.querySelectorAll('details[open]'), details => details.dataset.site));
    const focus = document.activeElement?.dataset.focus;
    sites.replaceChildren(...(settings.sites.length
      ? settings.sites.map(site => siteCard(site, open.has(site.id)))
      : [element('p', { class: 'panel muted' }, 'Add a site to start blocking it.')]
    ));
    if (focus) sites.querySelector(`[data-focus="${CSS.escape(focus)}"]`)?.focus({ preventScroll: true });

    const available = rules.PRESETS.filter(preset => !settings.sites.some(site => site.id === preset.id));
    presets.replaceChildren(...available.map(preset => button(preset.name, event => perform(
      () => requestAccess(preset, { type: 'add-site', input: preset.id }), feedback, event.currentTarget,
    ), 'preset')));

    searchHosts.replaceChildren(...settings.searchHosts.map(host => item(host, `Remove ${host}`, event => apply({
      type: 'remove-search-host', hostname: host,
    }, event.currentTarget))));
  }

  document.getElementById('add-site').addEventListener('submit', async event => {
    event.preventDefault();
    const input = document.getElementById('site-input');
    const site = rules.describeSite(input.value);
    if (!site) {
      feedback.textContent = 'Enter a website hostname or URL.';
      return;
    }
    const result = await perform(() => requestAccess(site, { type: 'add-site', input: site.id }), feedback, event.submitter);
    if (result) input.value = '';
  });

  document.getElementById('add-search-host').addEventListener('submit', async event => {
    event.preventDefault();
    const input = document.getElementById('search-input');
    const result = await apply({ type: 'add-search-host', input: input.value }, event.submitter);
    if (result) input.value = '';
  });

  function updateDashboard() {
    render().catch(error => { feedback.textContent = error.message; });
  }

  observeSettings(updateDashboard);
  updateDashboard();
})();
