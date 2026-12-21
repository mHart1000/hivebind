(() => {
  const { api, rules, element, button, getSettings, change, requestAccess, perform, observeSettings } = globalThis.HiveBindUI;
  const current = document.getElementById('current-site');
  const feedback = document.getElementById('feedback');
  const labels = {
    blocked: 'This page is blocked',
    allowed: 'This page is allowed',
    off: 'Site block is off',
    'missing-access': 'Site access is needed',
  };
  let update = 0;

  function action(label, operation, style) {
    return button(label, async event => {
      const result = await perform(operation, feedback, event.currentTarget);
      if (result) updatePopup();
    }, style);
  }

  async function blockSite(site) {
    // Some browsers close the popup while displaying the permission prompt.
    const key = `${rules.PENDING_SITE_PREFIX}${site.id}`;
    const pending = api.storage.session.set({ [key]: Date.now() + 5 * 60_000 }).catch(error => console.error(error));
    try {
      return await requestAccess(site, { type: 'add-site', input: site.id });
    } finally {
      await pending;
      await api.storage.session.remove(key).catch(error => console.error(error));
    }
  }

  async function refresh() {
    const revision = ++update;
    const [settings, [tab]] = await Promise.all([getSettings(), api.tabs.query({ active: true, currentWindow: true })]);
    const url = rules.webUrl(tab?.url);
    if (revision !== update) return;
    if (!url) {
      current.replaceChildren(element('p', { class: 'muted' }, 'Open a website to manage its block.'));
      return;
    }

    const status = rules.statusFor(settings, url, null);
    const descriptor = rules.describeSite(url.href);
    if (!descriptor) {
      current.replaceChildren(element('p', { class: 'muted' }, 'This website cannot be added.'));
      return;
    }
    const { site } = status;
    const heading = element('h1', {}, site?.name ?? descriptor.name);

    if (!site) {
      current.replaceChildren(
        heading,
        element('p', { class: 'muted' }, 'This site has no block.'),
        action('Block this site', () => blockSite(descriptor), 'primary'),
      );
      return;
    }

    let observed;
    if (site.access && tab?.id != null) {
      observed = await api.tabs.sendMessage(tab.id, { channel: 'hivebind-status' }, { frameId: 0 }).catch(() => null);
    }
    if (revision !== update) return;
    const liveSearch = status.state === 'blocked' && observed?.href === tab.url && observed.reason === 'search';
    const state = liveSearch ? 'allowed' : status.state;
    const controls = element('div', { class: 'popup-actions' });
    if (!site.access) {
      controls.append(action('Restore site access', () => requestAccess(site, { type: 'restore-access', siteId: site.id }), 'primary'));
    }
    controls.append(action(site.enabled ? 'Turn block off' : 'Turn block on', () => change({
      type: 'set-enabled', siteId: site.id, enabled: !site.enabled,
    }), site.enabled ? '' : 'primary'));

    function allow(exception) {
      return async () => {
        const active = await api.tabs.get(tab.id);
        if (rules.webUrl(active.url)?.href !== url.href) throw new Error('The page changed. Reopen the popup to allow it.');
        return change({ type: 'add-exception', siteId: site.id, ...exception });
      };
    }

    const page = rules.pageException(url);
    if (!rules.hasException(site, page)) controls.append(action('Allow this page', allow(page)));
    const subreddit = rules.subredditException(url);
    if (subreddit && !rules.hasException(site, subreddit)) {
      controls.append(action(`Allow r/${subreddit.value}`, allow(subreddit)));
    }

    current.replaceChildren(
      heading,
      element('p', { class: `site-status ${state}` }, liveSearch ? 'Allowed from search' : labels[state]),
      controls,
    );
  }

  function updatePopup() {
    refresh().catch(error => { feedback.textContent = error.message; });
  }

  observeSettings(updatePopup);
  updatePopup();
})();
