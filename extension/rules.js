(() => {
  const PRESETS = [
    { id: 'reddit.com', name: 'Reddit', hosts: ['reddit.com'] },
    { id: 'instagram.com', name: 'Instagram', hosts: ['instagram.com'] },
    { id: 'facebook.com', name: 'Facebook', hosts: ['facebook.com'] },
    { id: 'x.com', name: 'X / Twitter', hosts: ['x.com', 'twitter.com'] },
    { id: 'tiktok.com', name: 'TikTok', hosts: ['tiktok.com'] },
    { id: 'youtube.com', name: 'YouTube', hosts: ['youtube.com', 'youtu.be'] },
  ];

  const SEARCH_ENGINES = [
    { name: 'Google', hosts: [
      'google.com', 'google.ca', 'google.co.uk', 'google.com.au', 'google.co.nz',
      'google.co.in', 'google.co.jp', 'google.co.kr', 'google.com.br', 'google.com.mx',
      'google.de', 'google.fr', 'google.es', 'google.it', 'google.nl', 'google.pl',
    ].flatMap(host => [host, `www.${host}`]) },
    { name: 'Bing', hosts: ['bing.com', 'www.bing.com', 'cn.bing.com'] },
    { name: 'DuckDuckGo', hosts: ['duckduckgo.com', 'www.duckduckgo.com', 'html.duckduckgo.com', 'lite.duckduckgo.com'] },
    { name: 'Brave Search', hosts: ['search.brave.com'] },
  ];
  const SEARCH_HOSTS = new Set(SEARCH_ENGINES.flatMap(engine => engine.hosts));
  const REDDIT_FEEDS = new Set(['all', 'friends', 'mod', 'popular', 'random', 'randnsfw']);
  const STORAGE_KEY = 'settings';
  const PENDING_SITE_PREFIX = 'pending-site:';

  function webUrl(value) {
    if (typeof value !== 'string' || !value.trim()) return null;
    try {
      const url = new URL(value);
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null;
      if (url.hostname.endsWith('.')) url.hostname = url.hostname.slice(0, -1);
      return url;
    } catch {
      return null;
    }
  }

  function isAddress(host) {
    return host.startsWith('[') || /^(?:\d+\.){3}\d+$/.test(host);
  }

  function inputUrl(input) {
    const value = typeof input === 'string' ? input.trim() : '';
    const url = webUrl(value.includes('://') ? value : `https://${value}`);
    if (url && (isAddress(url.hostname) || /^[a-z0-9_](?:[a-z0-9_.-]*[a-z0-9_])?$/.test(url.hostname))) {
      return url;
    }
    return null;
  }

  function hostsMatch(host, scope) {
    return host === scope || (!isAddress(scope) && host.endsWith(`.${scope}`));
  }

  function describeSite(input) {
    const url = inputUrl(input);
    if (!url) return null;
    return PRESETS.find(preset => preset.hosts.some(host => hostsMatch(url.hostname, host))) ??
      { id: url.hostname, name: url.hostname, hosts: [url.hostname] };
  }

  function patternsFor(site) {
    return site.hosts.map(host => `*://${isAddress(host) ? '' : '*.'}${host}/*`);
  }

  function siteFor(sites, url) {
    let best = null;
    let specificity = 0;
    for (const site of sites) {
      for (const host of site.hosts) {
        if (host.length > specificity && hostsMatch(url.hostname, host)) {
          best = site;
          specificity = host.length;
        }
      }
    }
    return best;
  }

  function subredditName(input) {
    if (typeof input !== 'string') return null;
    const name = input.trim().replace(/^\/?r\//i, '').toLowerCase();
    return /^[a-z0-9_]{1,21}$/.test(name) && !REDDIT_FEEDS.has(name) ? name : null;
  }

  function subredditFrom(url) {
    if (!hostsMatch(url.hostname, 'reddit.com')) return null;
    const [, root, name] = url.pathname.split('/');
    if (root?.toLowerCase() !== 'r' || !name) return null;
    try {
      const decoded = decodeURIComponent(name);
      return /^[a-z0-9_]+$/i.test(decoded) ? subredditName(decoded) : null;
    } catch {
      return null;
    }
  }

  function pageException(url) {
    return { kind: 'page', value: url.href };
  }

  function subredditException(url) {
    const value = subredditFrom(url);
    return value ? { kind: 'subreddit', value } : null;
  }

  function hasException(site, exception) {
    return site.exceptions.some(item => item.kind === exception.kind && item.value === exception.value);
  }

  function isSearchHost(hostname, customHosts) {
    return SEARCH_HOSTS.has(hostname) || customHosts.includes(hostname);
  }

  function searchLanding(initialUrl, referrer, navigationType) {
    const source = webUrl(referrer);
    if (!source || !initialUrl || source.origin === initialUrl.origin || navigationType !== 'navigate') return null;
    return { href: initialUrl.href, hostname: source.hostname };
  }

  function statusFor(settings, url, landing) {
    if (!url) return { state: 'unsupported' };
    const site = siteFor(settings.sites, url);
    if (!site) return { state: 'unconfigured' };
    if (!site.enabled) return { state: 'off', site };
    if (!site.access) return { state: 'missing-access', site };
    const subreddit = subredditException(url);
    if (hasException(site, pageException(url)) || (subreddit && hasException(site, subreddit))) {
      return { state: 'allowed', reason: 'exception', site };
    }
    if (site.allowSearch && landing?.href === url.href && isSearchHost(landing.hostname, settings.searchHosts)) {
      return { state: 'allowed', reason: 'search', site };
    }
    return { state: 'blocked', site };
  }

  function readSettings(value) {
    return value ?? { version: 1, sites: [], searchHosts: [] };
  }

  globalThis.HiveBindRules = {
    PRESETS, SEARCH_ENGINES, STORAGE_KEY, PENDING_SITE_PREFIX, webUrl, inputUrl, hostsMatch, describeSite, patternsFor, siteFor,
    pageException, subredditName, subredditException, hasException, isSearchHost, searchLanding, statusFor, readSettings,
  };
})();
