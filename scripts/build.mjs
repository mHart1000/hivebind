import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const { version } = JSON.parse(await readFile(new URL('package.json', root), 'utf8'));
const manifest = {
  manifest_version: 3,
  name: 'HiveBind',
  version,
  description: 'Block distracting sites and allow the pages you came to use.',
  permissions: ['activeTab', 'scripting', 'storage'],
  optional_host_permissions: ['*://*/*'],
  action: { default_title: 'HiveBind', default_popup: 'popup.html' },
  options_ui: { page: 'dashboard.html', open_in_tab: true },
};

for (const [target, options] of Object.entries({
  chrome: { background: { service_worker: 'worker.js' } },
  firefox: {
    background: { scripts: ['rules.js', 'background.js'] },
    browser_specific_settings: {
      gecko: {
        id: 'hivebind@hivebind.local',
        strict_min_version: '147.0',
        data_collection_permissions: { required: ['none'] },
      },
    },
  },
})) {
  const output = new URL(`dist/${target}/`, root);
  await mkdir(output, { recursive: true });
  await cp(new URL('extension/', root), output, { recursive: true });
  await writeFile(new URL('manifest.json', output), `${JSON.stringify({ ...manifest, ...options }, null, 2)}\n`);
  console.log(`Built dist/${target}`);
}
