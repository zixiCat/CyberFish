const assert = require('node:assert/strict');
const { test } = require('node:test');
const { runInNewContext } = require('node:vm');
const { buildSync } = require('esbuild');
const { createElement } = require('react');
const { renderToStaticMarkup } = require('react-dom/server');

test('a fresh launch renders Learning first and each workspace link targets its own panel', () => {
  const { outputFiles } = buildSync({
    entryPoints: [require.resolve('../apps/web/src/app/features/commands/command-console.tsx')],
    bundle: true, write: false, platform: 'node', packages: 'external', jsx: 'automatic',
    define: { __CYBERFISH_VERSION__: JSON.stringify(require('../package.json').version) },
    loader: { '.css': 'empty' },
  });
  const bundle = { exports: {} };
  runInNewContext(outputFiles[0].text, {
    module: bundle, require, process,
    window: { location: { hash: '' }, matchMedia: () => ({ matches: false, addEventListener() {} }) },
    document: { documentElement: { classList: { toggle() {} }, style: {} } },
  });
  const html = renderToStaticMarkup(createElement(bundle.exports.CommandConsole));
  const links = [...html.matchAll(/<a [^>]*href="#([^"]+)"/g)].map(match => match[1]);
  const panels = [...html.matchAll(/<div id="([^"]+)" class="workspace-section">(<section.*?<\/section>)/gs)];
  assert.deepEqual(links, ['learn', 'command-library']);
  assert.deepEqual(panels.map(match => match[1]), links);
  assert.match(panels[0][2], /aria-label="Learning".*<textarea [^>]*id="selection-assistant-input"/s);
  assert.match(panels[1][2], /aria-label="Command Library".*<input [^>]*aria-label="Filter commands"/s);
});
