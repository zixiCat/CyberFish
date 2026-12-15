const { readFileSync } = require('node:fs');
const vm = require('node:vm');
const { transformSync } = require('esbuild');
const { createElement } = require('react');
const { renderToStaticMarkup } = require('react-dom/server');

// Render the real settings navigation and controls without Electron, portals or network access.
const renderSettings = document => {
  const stubs = {
    '../../components/animation/animated-modal': { AnimatedModal: ({ children }) => children },
    '../pet/pet-sync-panel': { PetSyncPanel: () => null },
    './settings-store': { useSettingsStore: () => ({ isOpen: true }) },
    './use-settings-configuration': { useSettingsConfiguration: () => ({ document, draft: {}, cleared: [] }) },
  };
  const load = name => {
    if (Object.hasOwn(stubs, name)) return stubs[name];
    if (!name.startsWith('./')) return require(name);
    const file = require.resolve('../../apps/web/src/app/features/settings/' + name + '.tsx');
    const { code } = transformSync(readFileSync(file, 'utf8'), { loader: 'tsx', jsx: 'automatic', format: 'cjs' });
    const module = { exports: {} };
    vm.runInNewContext(code, { module, exports: module.exports, require: load, window: {} }, { filename: file });
    return module.exports;
  };
  return renderToStaticMarkup(createElement(load('./settings-dialog').SettingsDialog));
};

module.exports = { renderSettings };
