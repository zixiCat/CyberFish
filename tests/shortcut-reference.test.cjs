const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { test } = require('node:test');
const { transformSync } = require('esbuild');

require.extensions['.ts'] = (module, filename) => module._compile(transformSync(readFileSync(filename, 'utf8'), {
  loader: 'ts', format: 'cjs', target: 'node22',
}).code, filename);
const { buildShortcutReferenceGroups, filterShortcutReferenceGroups } = require('../apps/web/src/app/features/shortcuts/shortcut-reference-data.ts');
const configuration = {
  desktopShortcut: 'Control+Shift+Space', desktopShortcutAvailable: true, desktopAvailable: true,
  selectionAssistantShortcut: 'Control+Alt+A', selectionSpeakerShortcut: 'Control+Alt+S',
  isLoading: false, error: null,
};
const entries = (groups) => groups.flatMap(group => group.shortcuts);
const find = (groups, id) => entries(groups).find(entry => entry.id === id);

test('key aliases, case, and optional spacing find the same shortcuts', () => {
  const groups = buildShortcutReferenceGroups(configuration);
  for (const query of ['Ctrl+K', 'Control + K', ' CTRL K ', 'Command+k', 'CmdK']) {
    assert.ok(find(filterShortcutReferenceGroups(groups, query), 'quick-search'), query);
  }
  assert.ok(find(filterShortcutReferenceGroups(groups, 'Option+I'), 'input'));
  assert.ok(find(filterShortcutReferenceGroups(groups, 'Command + Return'), 'newline'));
  assert.ok(find(filterShortcutReferenceGroups(groups, 'Esc'), 'dismiss'));
});

test('search combines action, group, and keys without mutating the full catalog', () => {
  const groups = buildShortcutReferenceGroups(configuration);
  const snapshot = structuredClone(groups);
  const results = filterShortcutReferenceGroups(groups, 'companion 40');
  assert.deepEqual(entries(results).map(entry => entry.id), ['pet-move-fast']);
  assert.equal(results[0].title, 'Companion');
  assert.equal(entries(filterShortcutReferenceGroups(groups, 'companion')).length, groups.find(group => group.id === 'companion').shortcuts.length);
  assert.deepEqual(filterShortcutReferenceGroups(groups, 'no-such-shortcut'), []);
  assert.deepEqual(filterShortcutReferenceGroups(groups, ' \n\t '), groups);
  assert.deepEqual(groups, snapshot);
});

test('spaced modifier chords match the key combination rather than unrelated action words', () => {
  const groups = buildShortcutReferenceGroups(configuration);
  for (const query of ['Alt O', 'alt + o', 'Option O']) {
    assert.deepEqual(entries(filterShortcutReferenceGroups(groups, query)).map(entry => entry.id), ['output']);
  }
  assert.deepEqual(entries(filterShortcutReferenceGroups(groups, 'Control Shift')).map(entry => entry.id), ['previous-tool', 'desktop-search']);
});

test('native configuration uses the provided current values and keeps unavailable registrations honest', () => {
  const groups = buildShortcutReferenceGroups({ ...configuration, desktopShortcut: 'Alt+F9', desktopShortcutAvailable: false });
  const desktop = find(groups, 'desktop-search');
  assert.deepEqual(desktop.keys, ['Alt+F9']);
  assert.equal(desktop.status, 'Unavailable');
  assert.equal(find(groups, 'selection-assistant'), undefined);
  assert.deepEqual(filterShortcutReferenceGroups(groups, 'Ctrl+Alt+A'), []);
  assert.deepEqual(find(groups, 'selection-speaker').keys, ['Control+Alt+S']);
  assert.ok(find(filterShortcutReferenceGroups(groups, 'Ctrl+Alt+S'), 'selection-speaker'));
});

test('loading and failed selection configuration cannot expose stale or guessed shortcuts', () => {
  for (const state of [{ isLoading: true }, { error: 'Service unavailable' }]) {
    const groups = buildShortcutReferenceGroups({ ...configuration, ...state });
    const entry = find(groups, 'selection-speaker');
    assert.deepEqual(entry.keys, []);
    assert.equal(entry.status, state.isLoading ? 'Loading' : 'Unavailable');
  }
});

test('missing desktop support and empty configured values remain visibly unavailable', () => {
  const groups = buildShortcutReferenceGroups({
    ...configuration, desktopAvailable: false, desktopShortcut: '', desktopShortcutAvailable: false,
    selectionSpeakerShortcut: null,
  });
  assert.deepEqual(find(groups, 'desktop-search').keys, []);
  assert.equal(find(groups, 'desktop-search').status, 'Unavailable');
  assert.match(find(groups, 'desktop-search').description, /Requires the desktop app/);
  assert.equal(find(groups, 'selection-speaker').status, 'Unavailable');
  assert.deepEqual(find(groups, 'selection-speaker').keys, []);
});
