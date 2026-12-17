import assert from 'node:assert/strict';
import { test } from 'node:test';
import { quickAccessActions } from '../client/quick-access.js';
import { catalog, xgdNames } from '../worker/web-operations.mjs';

const commands = [
  ...catalog(xgdNames.join(','), '', ''),
  { name: 'command-output', title: 'Show output inside Command Library' },
];
const labels = (query, list = commands) => quickAccessActions(query, list, {}).map(([label]) => label);

test('nonmatches leave only the contextual action, even with command names and descriptions', () => {
  for (const query of ['how to', 'how', 'how output', 'earn', 'qwn cht', 'hat omni', 'qwen missing', '...']) {
    assert.deepEqual(labels(query), ['Learn “' + query + '”'], query);
  }
});

test('all terms must match on word boundaries regardless of case, separators or order', () => {
  for (const query of ['qwen-chat-om', 'OMN qwe', 'xgd omni']) {
    assert.deepEqual(labels(query), ['xgd-qwen-chat-omni-test', 'Learn “' + query + '”']);
  }
  assert.deepEqual(labels('show out'), ['command-output', 'Learn “show out”']);
  assert.deepEqual(labels('key sho'), ['Keyboard shortcuts', 'Learn “key sho”']);
  assert.deepEqual(labels('pref'), ['Settings', 'Learn “pref”']);
});

test('exact names and phrases outrank reordered terms and prefixes', () => {
  const named = ['howard-tool', 'to-show-how', 'guide-how-to-test', 'how-to'].map(name => ({ name }));
  assert.deepEqual(labels('  HOW   to ', [...commands, ...named]), [
    'how-to', 'guide-how-to-test', 'to-show-how', 'howard-tool', 'Learn “HOW   to”',
  ]);
});

test('defaults keep their order and action callbacks receive the original input', () => {
  assert.deepEqual(labels('  '), ['Learning', 'Commands', 'Settings', 'Keyboard shortcuts',
    ...commands.map(item => item.name)]);
  const calls = [];
  const handlers = { navigate: (...args) => calls.push(args) };
  const actions = quickAccessActions('  Qwen   om  ', commands, handlers);
  assert.deepEqual(calls, []);
  actions[0][1]();
  actions.at(-1)[1]();
  assert.deepEqual(calls, [['command-library', 'xgd-qwen-chat-omni-test'], ['learn', 'Qwen   om']]);
});
