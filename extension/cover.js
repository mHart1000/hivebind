(() => {
  if (globalThis.hiveBindCoverStarted) return;
  globalThis.hiveBindCoverStarted = true;

  const api = globalThis.browser ?? globalThis.chrome;
  const rules = globalThis.HiveBindRules;
  const initialUrl = rules.webUrl(location.href);
  const navigationType = performance.getEntriesByType('navigation')[0]?.type;
  let landing = rules.searchLanding(initialUrl, document.referrer, navigationType);
  let settings;
  let revision = 0;
  let host;
  let dialog;

  function pauseMedia(event) {
    if (event.target instanceof HTMLMediaElement) event.target.pause();
  }

  function showCover() {
    if (host?.isConnected) return;
    if (!document.documentElement) return;

    host = document.createElement('div');
    const shadow = host.attachShadow({ mode: 'closed' });
    const styles = new CSSStyleSheet();
    styles.replaceSync(`
      dialog {
        position: fixed; inset: 0; box-sizing: border-box; margin: 0; padding: 24px;
        border: 0; width: 100%; height: 100%; max-width: none; max-height: none;
        color: #f9fafb; background: #15231f; text-align: center;
        font: 16px/1.55 system-ui, sans-serif;
        overscroll-behavior: contain;
      }
      dialog[open] { display: grid; place-items: center; }
      dialog::backdrop { background: #15231f; }
      h1 { font-size: clamp(28px, 6vw, 48px); letter-spacing: -.04em; margin: 0 0 12px; }
      p { color: #ccdcd4; margin: 0; }
    `);
    shadow.adoptedStyleSheets = [styles];
    dialog = document.createElement('dialog');
    dialog.setAttribute('aria-labelledby', 'hivebind-block-title');
    dialog.setAttribute('aria-describedby', 'hivebind-block-detail');
    dialog.setAttribute('closedby', 'none');
    dialog.addEventListener('cancel', event => event.preventDefault());

    const text = document.createElement('div');
    const title = document.createElement('h1');
    title.id = 'hivebind-block-title';
    title.textContent = 'This page is blocked';
    const detail = document.createElement('p');
    detail.id = 'hivebind-block-detail';
    detail.textContent = 'Open HiveBind in the toolbar to manage this site.';
    text.append(title, detail);
    dialog.append(text);
    shadow.append(dialog);
    document.documentElement.append(host);
    dialog.showModal();

    document.addEventListener('play', pauseMedia, true);
    for (const media of document.querySelectorAll('video, audio')) media.pause();
  }

  function removeCover() {
    if (!host) return;
    if (dialog.open) dialog.close();
    host.remove();
    host = null;
    dialog = null;
    document.removeEventListener('play', pauseMedia, true);
  }

  function currentStatus() {
    const url = rules.webUrl(location.href);
    if (landing && landing.href !== url?.href) landing = null;
    return settings ? rules.statusFor(settings, url, landing) : null;
  }

  function render() {
    if (currentStatus()?.state === 'blocked') showCover();
    else removeCover();
  }

  function refreshSettings() {
    const request = ++revision;
    api.storage.local.get(rules.STORAGE_KEY).then(result => {
      if (request !== revision) return;
      settings = rules.readSettings(result[rules.STORAGE_KEY]);
      render();
    }).catch(removeCover);
  }

  api.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes[rules.STORAGE_KEY]) return;
    revision++;
    settings = rules.readSettings(changes[rules.STORAGE_KEY].newValue);
    render();
  });
  globalThis.navigation?.addEventListener('currententrychange', event => {
    if (event.navigationType === 'traverse') landing = null;
    render();
  });
  addEventListener('popstate', () => { landing = null; render(); });
  addEventListener('hashchange', render);
  addEventListener('pageshow', event => {
    if (event.persisted) landing = null;
    refreshSettings();
  });
  document.addEventListener('DOMContentLoaded', render, { once: true });

  api.runtime.onMessage.addListener((message, sender, reply) => {
    if (message?.channel !== 'hivebind-status' || !sender.url?.startsWith(api.runtime.getURL(''))) return;
    const status = currentStatus();
    reply({ href: location.href, state: status?.state, reason: status?.reason });
  });
  refreshSettings();
})();
