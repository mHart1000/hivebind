(() => {
  const api = globalThis.browser ?? globalThis.chrome;
  const rules = globalThis.HiveBindRules;
  const scriptId = 'hivebind-cover';
  const scriptFiles = ['rules.js', 'cover.js'];
  let pending = Promise.resolve();

  function serialize(operation) {
    const result = pending.then(operation);
    pending = result.catch(() => {});
    return result;
  }

  async function load() {
    const saved = await api.storage.local.get(rules.STORAGE_KEY);
    return rules.readSettings(saved[rules.STORAGE_KEY]);
  }

  async function injectIntoOpenTabs(patterns) {
    if (!patterns.length) return;
    const tabs = await api.tabs.query({ url: patterns, discarded: false });
    await Promise.allSettled(tabs.filter(tab => tab.id != null).map(tab => api.scripting.executeScript({
      target: { tabId: tab.id }, files: scriptFiles,
    })));
  }

  async function synchronize(settings, forceInjection = false) {
    for (const site of settings.sites) {
      site.access = await api.permissions.contains({ origins: rules.patternsFor(site) });
    }
    const matches = [...new Set(settings.sites.filter(site => site.access).flatMap(rules.patternsFor))].sort();
    const [existing] = await api.scripting.getRegisteredContentScripts({ ids: [scriptId] });
    const previous = (existing?.matches ?? []).slice().sort();

    if (JSON.stringify(previous) !== JSON.stringify(matches)) {
      if (!matches.length) {
        await api.scripting.unregisterContentScripts({ ids: [scriptId] });
      } else if (existing) {
        await api.scripting.updateContentScripts([{ id: scriptId, matches }]);
      } else {
        await api.scripting.registerContentScripts([{
          id: scriptId, js: scriptFiles, matches, runAt: 'document_start',
        }]);
      }
    }

    await api.storage.local.set({ [rules.STORAGE_KEY]: settings });
    await injectIntoOpenTabs(forceInjection ? matches : matches.filter(pattern => !previous.includes(pattern)));
    return settings;
  }

  async function releaseUnusedAccess(removed, sites) {
    const { origins = [] } = await api.permissions.getAll();
    const keep = sites.flatMap(site => site.hosts);
    const unused = origins.filter(origin => {
      const host = /^\*:\/\/(?:\*\.)?([^/]+)\/\*$/.exec(origin)?.[1];
      return host && removed.hosts.some(scope => rules.hostsMatch(scope, host)) &&
        !keep.some(scope => rules.hostsMatch(scope, host));
    });
    if (unused.length) await api.permissions.remove({ origins: unused });
  }

  function exceptionFor(site, kind, value) {
    if (kind === 'subreddit' && site.id === 'reddit.com') {
      const name = rules.subredditName(value);
      if (name) return { kind, value: name };
    }
    if (kind === 'page') {
      const url = rules.webUrl(value);
      if (url && site.hosts.some(host => rules.hostsMatch(url.hostname, host))) return rules.pageException(url);
    }
    throw new Error(kind === 'page' ? 'Enter a full page URL on this site.' : 'Enter a subreddit name.');
  }

  async function dispatch(action) {
    const settings = await load();
    const site = settings.sites.find(candidate => candidate.id === action.siteId);

    switch (action.type) {
      case 'add-site': {
        const descriptor = rules.describeSite(action.input);
        if (!descriptor) throw new Error('Enter a website hostname or URL.');
        if (!await api.permissions.contains({ origins: rules.patternsFor(descriptor) })) {
          throw new Error('The browser did not grant site access.');
        }
        const saved = settings.sites.find(candidate => candidate.id === descriptor.id);
        if (saved?.access) return settings;
        if (!saved) {
          settings.sites.push({ ...descriptor, enabled: true, allowSearch: false, exceptions: [] });
        }
        return synchronize(settings, true);
      }
      case 'restore-access':
        if (!site) throw new Error('This site is no longer saved.');
        if (!await api.permissions.contains({ origins: rules.patternsFor(site) })) {
          throw new Error('The browser did not grant site access.');
        }
        return synchronize(settings, true);
      case 'remove-site': {
        if (!site) return settings;
        settings.sites = settings.sites.filter(candidate => candidate.id !== action.siteId);
        await synchronize(settings);
        await releaseUnusedAccess(site, settings.sites);
        return settings;
      }
      case 'set-enabled':
      case 'set-search':
        if (!site) throw new Error('This site is no longer saved.');
        if (action.type === 'set-enabled') site.enabled = action.enabled === true;
        if (action.type === 'set-search') site.allowSearch = action.enabled === true;
        break;
      case 'add-exception': {
        if (!site) throw new Error('This site is no longer saved.');
        const exception = exceptionFor(site, action.kind, action.value);
        if (!rules.hasException(site, exception)) site.exceptions.push(exception);
        break;
      }
      case 'remove-exception':
        if (!site) throw new Error('This site is no longer saved.');
        site.exceptions = site.exceptions.filter(item => item.kind !== action.kind || item.value !== action.value);
        break;
      case 'add-search-host': {
        const url = rules.inputUrl(action.input);
        if (!url) throw new Error('Enter a search engine hostname.');
        if (rules.isSearchHost(url.hostname, settings.searchHosts)) {
          throw new Error('That search engine hostname is already listed.');
        }
        settings.searchHosts.push(url.hostname);
        break;
      }
      case 'remove-search-host':
        settings.searchHosts = settings.searchHosts.filter(host => host !== action.hostname);
        break;
      default:
        throw new Error('Unknown settings change.');
    }

    await api.storage.local.set({ [rules.STORAGE_KEY]: settings });
    return settings;
  }

  function refresh(forceInjection = false) {
    serialize(async () => synchronize(await load(), forceInjection)).catch(error => console.error(error));
  }

  function finishPendingSiteAdds() {
    serialize(async () => {
      const pendingAdds = await api.storage.session.get();
      for (const [key, expires] of Object.entries(pendingAdds)) {
        if (!key.startsWith(rules.PENDING_SITE_PREFIX)) continue;
        const input = key.slice(rules.PENDING_SITE_PREFIX.length);
        const site = rules.describeSite(input);
        if (site && expires > Date.now()) {
          if (!await api.permissions.contains({ origins: rules.patternsFor(site) })) continue;
          await dispatch({ type: 'add-site', input });
        }
        await api.storage.session.remove(key);
      }
    }).catch(error => console.error(error));
  }

  api.runtime.onInstalled.addListener(() => refresh(true));
  api.runtime.onStartup.addListener(() => refresh(true));
  api.permissions.onAdded.addListener(() => {
    refresh();
    finishPendingSiteAdds();
  });
  api.permissions.onRemoved.addListener(() => refresh());
  api.storage.onChanged.addListener((changes, area) => {
    if (area === 'session' && Object.entries(changes).some(([key, change]) =>
      key.startsWith(rules.PENDING_SITE_PREFIX) && change.newValue != null)) finishPendingSiteAdds();
  });
  api.runtime.onMessage.addListener((message, sender, reply) => {
    if (message?.channel !== 'hivebind-settings' || !sender.url?.startsWith(api.runtime.getURL(''))) return;
    serialize(() => dispatch(message.action)).then(
      settings => reply({ settings }),
      error => reply({ error: error.message }),
    );
    return true;
  });
})();
