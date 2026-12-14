const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { test } = require('node:test');
const { transformSync } = require('esbuild');

require.extensions['.ts'] = (module, filename) => module._compile(transformSync(readFileSync(filename, 'utf8'), {
  loader: 'ts', format: 'cjs', target: 'node22',
}).code, filename);
const { getAppShortcut, keyTipCodes, advanceKeyTip, resolveShortcutSection } = require('../apps/web/src/app/components/shortcut-keys.ts');
const key = (overrides = {}) => ({
  key: 'Enter', altKey: true, ctrlKey: false, metaKey: false, shiftKey: false,
  repeat: false, isComposing: false, keyCode: 13, ...overrides,
});

test('app shortcuts require the intended modifier and preserve text entry chords', () => {
  assert.equal(getAppShortcut(key()), 'primary');
  assert.equal(getAppShortcut(key({ key: 'Backspace' })), 'clear');
  assert.equal(getAppShortcut(key({ key: 'I' })), 'input');
  assert.equal(getAppShortcut(key({ key: 'o' })), 'output');
  assert.equal(getAppShortcut(key({ key: 'T' })), 'theme');
  assert.equal(getAppShortcut(key({ key: 'u' })), 'pet-sync');
  assert.equal(getAppShortcut(key({ key: 'F2', altKey: false })), 'hints');
  assert.equal(getAppShortcut(key({ key: 'F1', altKey: false })), 'reference');
  assert.equal(getAppShortcut(key({ key: ',', altKey: false, ctrlKey: true })), 'settings');
  assert.equal(getAppShortcut(key({ key: ',', altKey: false, metaKey: true })), 'settings');
  assert.equal(getAppShortcut(key({ key: ',', ctrlKey: true })), undefined);
  assert.equal(getAppShortcut(key({ key: 'F1' })), undefined);
  assert.equal(getAppShortcut(key({ key: 'F1', altKey: false, ctrlKey: true })), undefined);
  for (const event of [key({ altKey: false }), key({ ctrlKey: true }), key({ metaKey: true }), key({ shiftKey: true })]) {
    assert.equal(getAppShortcut(event), undefined);
  }
});

test('IME and held keys cannot activate actions, and held shortcuts can still be consumed', () => {
  for (const overrides of [{ isComposing: true }, { keyCode: 229 }, { repeat: true }]) {
    assert.equal(getAppShortcut(key(overrides)), undefined);
  }
  assert.equal(getAppShortcut(key({ repeat: true }), true), 'primary');
  assert.equal(getAppShortcut(key({ isComposing: true }), true), undefined);
});

test('every hint has an unambiguous fixed-width number, including large result lists', () => {
  for (const count of [0, 1, 9, 26, 99, 100, 121]) {
    const codes = keyTipCodes(count);
    assert.equal(new Set(codes).size, count);
    assert.ok(codes.every(code => code.length === Math.max(2, String(count).length)));
    assert.ok(codes.every(code => !codes.some(other => other !== code && other.startsWith(code))));
  }
});

test('partial and invalid hint numbers cannot activate a different control', () => {
  const codes = keyTipCodes(12);
  assert.deepEqual(advanceKeyTip(codes, '', '0'), { prefix: '0', match: undefined });
  assert.deepEqual(advanceKeyTip(codes, '0', '2'), { prefix: '02', match: '02' });
  assert.deepEqual(advanceKeyTip(codes, '1', '9'), { prefix: '', match: undefined });
  assert.deepEqual(advanceKeyTip(codes, '', 'x'), { prefix: '' });
});

test('scrolled-off focused inputs and stale hashes cannot select a hidden command tool', () => {
  assert.equal(resolveShortcutSection('command-library', false, 'translation', 'command-library'), 'learn');
  assert.equal(resolveShortcutSection('selection-assistant', true, 'translation', 'command-library'), 'learn');
  assert.equal(resolveShortcutSection(undefined, false, 'translation', 'command-library'), 'learn');
  assert.equal(resolveShortcutSection(undefined, false, undefined, 'selection-assistant'), 'learn');
  assert.equal(resolveShortcutSection('learn', true, 'command-library', 'translation'), 'learn');
  assert.equal(resolveShortcutSection('invalid', true, 'invalid', 'invalid'), 'learn');
  assert.equal(resolveShortcutSection(undefined, false, undefined, ''), 'learn');
  assert.equal(resolveShortcutSection(undefined, false, undefined, 'command-library'), 'command-library');
  assert.equal(resolveShortcutSection(undefined, false, undefined, 'command-output'), 'command-library');
  assert.equal(resolveShortcutSection(undefined, false, undefined, 'execution-log'), 'command-library');
});
