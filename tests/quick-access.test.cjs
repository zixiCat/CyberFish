const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { test } = require('node:test');
const { transformSync } = require('esbuild');

require.extensions['.ts'] = (module, filename) => module._compile(transformSync(readFileSync(filename, 'utf8'), {
  loader: 'ts', format: 'cjs', target: 'node22',
}).code, filename);
const { buildQuickAccessResults } = require('../apps/web/src/app/features/quick-access/quick-access-results.ts');
const commands = [
  { name: 'qwen-embed-test', command: 'bash commands/xgd/qwen-embed-test.bash', folder: 'xgd' },
  { name: 'qwen-chat-llm-test', command: 'bash commands/xgd/qwen-chat-llm-test.bash', folder: 'xgd' },
  { name: 'xgd-qwen-chat-omni-test', command: 'bash ./commands/xgd/qwen-chat-omni-test.bash', folder: 'xgd' },
];

test('empty input offers tools without a text submission or an accidental command run', () => {
  const results = buildQuickAccessResults(' \n ', commands);
  assert.equal(results.length, 6);
  assert.equal(results.filter(result => result.id === 'learn').length, 1);
  assert.ok(results.every(result => ['navigate', 'shortcuts', 'settings', 'pet-sync'].includes(result.action.kind)));
  assert.deepEqual(results.find(result => result.id === 'keyboard-shortcuts').action, { kind: 'shortcuts' });
});

test('settings can be found by environment and preferences terminology without running an action', () => {
  for (const query of ['settings', 'preferences', '.env', 'configuration']) {
    const result = buildQuickAccessResults(query, commands).find(item => item.id === 'settings');
    assert.deepEqual(result.action, { kind: 'settings' });
  }
});

test('animation sync can be found by pet actions and expression terminology without starting it', () => {
  for (const query of ['sync', 'fish girl', 'emotions', 'animations', 'expressions']) {
    const result = buildQuickAccessResults(query, commands).find(item => item.id === 'pet-sync');
    assert.deepEqual(result.action, { kind: 'pet-sync' });
  }
});

test('tool aliases and multiple search terms find the right destination', () => {
  for (const query of ['language learning', 'learn', 'assistant', 'translation']) {
    const learning = buildQuickAccessResults(query, commands).filter(result => result.action.kind === 'navigate' && result.action.anchor === 'learn');
    assert.equal(learning.length, 1);
    assert.equal(learning[0].title, 'Learning');
    assert.deepEqual(learning[0].action, { kind: 'navigate', anchor: 'learn' });
  }
  const tools = buildQuickAccessResults('dictionary', commands).filter(result => result.group === 'Tools');
  assert.deepEqual(tools.map(result => result.action), [{ kind: 'navigate', anchor: 'learn' }]);
  const output = buildQuickAccessResults('execution output', commands)[0];
  assert.equal(output.id, 'command-output');
  assert.deepEqual(output.action, { kind: 'navigate', anchor: 'command-output' });
});

test('keyboard help is searchable without submitting text or changing tools', () => {
  for (const query of ['keyboard shortcuts', 'hotkeys', 'keybindings', 'F1']) {
    const result = buildQuickAccessResults(query, commands).find(item => item.group === 'Tools');
    assert.equal(result.id, 'keyboard-shortcuts');
    assert.deepEqual(result.action, { kind: 'shortcuts' });
  }
});

test('command search matches names, paths, and folders independently of case and word order', () => {
  const results = buildQuickAccessResults('EMBED XGD', commands).filter(result => result.group === 'Saved commands');
  assert.equal(results.length, 1);
  assert.equal(results[0].action.command, commands[0]);
});

test('how to keeps only the contextual action, without unrelated tools or saved commands', () => {
  for (const query of ['how to', 'how', 'how output', 'qwn cht', 'hat omni', 'qwen missing', '...']) {
    const results = buildQuickAccessResults(query, commands);
    assert.deepEqual(results.map(item => item.id), ['learn-text'], query);
    assert.equal(results[0].group, 'Actions');
    assert.deepEqual(results[0].action, { kind: 'learn', text: query });
  }
});

test('word prefixes match across label, description, alias and command path boundaries', () => {
  for (const query of ['show out', 'comm out', 'logs comm']) {
    assert.deepEqual(buildQuickAccessResults(query, commands).map(item => item.id), ['command-output', 'learn-text']);
  }
  for (const query of ['qwen-chat-om', 'OMN qwe', 'bash ./commands/xgd/qwen-chat-omni']) {
    assert.deepEqual(buildQuickAccessResults(query, commands).map(item => item.id), [
      'command:xgd-qwen-chat-omni-test', 'learn-text',
    ]);
  }
});

test('exact names and contiguous phrases rank above scattered terms and prefixes', () => {
  const named = ['howard-tool', 'to-show-how', 'guide-how-to-test', 'how-to'].map(name => ({
    name, command: 'bash ./guide.bash', folder: 'zixiCat',
  }));
  assert.deepEqual(buildQuickAccessResults('  HOW   to ', [...commands, ...named]).map(item => item.id), [
    'command:how-to', 'command:guide-how-to-test', 'command:to-show-how', 'command:howard-tool', 'learn-text',
  ]);
  assert.equal(buildQuickAccessResults('command library', commands)[0].id, 'command-library');
  assert.equal(buildQuickAccessResults('learning', commands)[0].id, 'learn');
});

test('arbitrary text offers one unified learning action and preserves the exact request', () => {
  const text = 'Explain this:\n  a + b = c';
  const results = buildQuickAccessResults(`  ${text}  `, commands);
  assert.deepEqual(results.map(result => result.action), [
    { kind: 'learn', text },
  ]);
});

test('a busy command stays visible but cannot run while text actions remain available', () => {
  const results = buildQuickAccessResults('qwen', commands, true);
  assert.ok(results.filter(result => result.group === 'Saved commands').every(result => result.disabled));
  assert.ok(results.filter(result => result.group === 'Actions').every(result => !result.disabled));
});

test('an unrecognized shell command cannot become an executable palette result', () => {
  const results = buildQuickAccessResults('echo something-unlisted', commands);
  assert.ok(results.every(result => result.action.kind !== 'command'));
});
