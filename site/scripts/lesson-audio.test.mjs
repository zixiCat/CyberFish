import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import grammar from '../worker/parts-of-speech.cjs';

const client = readFileSync(new URL('../client/learning.js', import.meta.url), 'utf8');
test('sentence lessons omit speech for both providers while completed vocabulary retains it', () => {
  for (const speech of [true, false]) {
    const render = runInNewContext(client + '\nLearningResult', {
      ...grammar, copyHighlight: {}, useCapabilities: () => ({ learning: true, speech }),
      React: { useRef: () => ({}) }, useSetState: initial => [initial],
      messageApi: { useMessage: () => [{}] }, Button: 'Button', HostedSpeech: 'HostedSpeech',
      displayMnemonic: () => null, h: (type, props, ...children) => ({ type, props, children }),
    });
    for (const kind of ['sentence', 'word', 'phrase']) {
      for (const complete of [true, false]) {
        const result = { kind, headword: 'test', suggestion: 'A test.', similar: [], examples: [] };
        const article = render({ result, complete, input: result.headword });
        const row = article.children.find(node => node?.props?.className === 'fish-tools');
        assert.equal(Boolean(row), kind !== 'sentence');
        const player = row?.children.find(node => node?.type === 'HostedSpeech' || node?.type?.name === 'DeviceSpeech');
        assert.equal(player?.props.text, complete && kind !== 'sentence' ? result.headword : undefined);
      }
    }
  }
});

test('the hosted lesson copies a single inline mnemonic for current and saved results', () => {
  const helpers = ['word-parts', 'result'].map(name =>
    readFileSync(new URL('../worker/' + name + '.js', import.meta.url), 'utf8')).join('\n');
  const writes = [];
  const { render, parse } = runInNewContext(helpers + '\n' + client + '\n({render: LearningResult, parse: parseLesson})', {
    ...grammar, copyHighlight: {}, useCapabilities: () => ({ learning: false }), Button: 'Button',
    React: { useRef: () => ({}) }, useSetState: initial => [initial],
    messageApi: { useMessage: () => [{ success() {} }] },
    navigator: { clipboard: { writeText: text => writes.push(text) } },
    h: (type, props, ...children) => ({ type, props, children }),
  });
  const text = node => typeof node === 'string' ? node : Array.isArray(node)
    ? node.map(text).join('') : node?.children ? text(node.children) : '';
  const base = { kind: 'word', headword: 'nonce', simple: 'A value used once.', suggestion: 'Use a nonce.',
    explanation: 'A one-time value.', examples: ['Use a new nonce.'], casual: 'Use it once.', similar: [],
    chinese: { meaning: 'Hidden', explanation: 'Hidden' } };
  for (const [data, expected] of [
    [base, 'Think N (number) + once (one time) → a value used only once'],
    [{ ...base, headword: 'qux', mnemonic: 'Picture a box.', etymology: 'Picture a box!' }, 'Picture a box.'],
    [{ ...base, kind: 'phrase', headword: 'take care of', mnemonic: 'Fill the bowl.' }, 'Fill the bowl.'],
  ]) {
    const result = parse(JSON.stringify(data), data.headword);
    const article = render({ result, input: data.headword, complete: true });
    const rows = article.children.filter(n => n?.props?.['aria-label'] === 'Mnemonic');
    assert.equal(rows.length, 1);
    assert.equal(text(rows[0]).replaceAll('\u00a0', ' '), 'Mnemonic: ' + expected);
    assert.doesNotMatch(text(article), /Etymology|Memory association|How to remember|Contrast/);
    rows[0].children[0].props.onClick({ detail: 0 });
    assert.equal(writes.pop(), expected);
  }
});
