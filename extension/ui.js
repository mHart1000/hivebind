(() => {
  const api = globalThis.browser ?? globalThis.chrome;
  const rules = globalThis.HiveBindRules;

  function element(tag, attributes = {}, ...children) {
    const node = document.createElement(tag);
    for (const [name, value] of Object.entries(attributes)) {
      if (value != null) node.setAttribute(name, value);
    }
    node.append(...children);
    return node;
  }

  function button(label, handler, style = '') {
    const node = element('button', { type: 'button', class: style }, label);
    node.addEventListener('click', handler);
    return node;
  }

  async function getSettings() {
    const stored = await api.storage.local.get(rules.STORAGE_KEY);
    return rules.readSettings(stored[rules.STORAGE_KEY]);
  }

  async function change(action) {
    const result = await api.runtime.sendMessage({ channel: 'hivebind-settings', action });
    if (result.error) throw new Error(result.error);
    return result.settings;
  }

  async function requestAccess(site, action) {
    const granted = await api.permissions.request({ origins: rules.patternsFor(site) });
    if (!granted) throw new Error('Site access was declined.');
    return change(action);
  }

  async function perform(asyncOperation, feedback, control) {
    feedback.textContent = '';
    if (control) control.disabled = true;
    try {
      return await asyncOperation();
    } catch (error) {
      feedback.textContent = error.message;
      return null;
    } finally {
      if (control) control.disabled = false;
    }
  }

  function observeSettings(listener) {
    api.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes[rules.STORAGE_KEY]) listener();
    });
  }

  globalThis.HiveBindUI = { api, rules, element, button, getSettings, change, requestAccess, perform, observeSettings };
})();
