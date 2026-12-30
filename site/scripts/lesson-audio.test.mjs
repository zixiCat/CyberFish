import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import grammar from '../worker/parts-of-speech.cjs';

const client = readFileSync(new URL('../client/learning.js', import.meta.url), 'utf8');
const verbHelper = readFileSync(new URL('../worker/verb-forms.js', import.meta.url), 'utf8');
test('sentence lessons omit speech for both providers while completed vocabulary retains it', () => {
  for (const speech of [true, false]) {
    const render = runInNewContext(verbHelper + '\n' + client + '\nLearningResult', {
      ...grammar, copyHighlight: {}, useCapabilities: () => ({ learning: true, speech }),
      React: { useRef: () => ({}) }, useSetState: initial => [initial],
      messageApi: { useMessage: () => [{}] }, Button: 'Button', HostedSpeech: 'HostedSpeech',
      MemoryGif: function MemoryGif() {},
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
        if (kind !== 'sentence') {
          const ticket = { signature: 'signed-scene-fixture' };
          const early = render({ result: { ...result, image: ticket }, complete: false, input: result.headword });
          const image = early.children.find(node => node?.type?.name === 'MemoryGif');
          assert.equal(image?.props.ticket, ticket, 'early signed vocabulary scene mounts before lesson completion');
          assert(!early.children.some(node => node?.props?.['aria-controls']));
        }
      }
    }
  }
});

test('the hosted lesson copies a single inline mnemonic for current and saved results', () => {
  const helpers = ['word-parts', 'verb-forms', 'result'].map(name =>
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

test('hosted verb fields share the metadata row and copy independently without misleading forms', () => {
  const helpers = ['word-parts', 'verb-forms', 'result'].map(name =>
    readFileSync(new URL('../worker/' + name + '.js', import.meta.url), 'utf8')).join('\n');
  const writes = [];
  const { render, parse } = runInNewContext(helpers + '\n' + client + '\n({render: LearningResult, parse: parseLesson})', {
    ...grammar, copyHighlight: {}, useCapabilities: () => ({ learning: false }), Button: 'Button',
    React: { useRef: () => ({}) }, useSetState: initial => [initial],
    messageApi: { useMessage: () => [{ success() {} }] },
    navigator: { clipboard: { writeText: text => writes.push(text) } },
    h: (type, props, ...children) => ({ type, props, children }),
  });
  const base = { kind: 'word', headword: 'hide', ipa: '/haɪd/', partsOfSpeech: ['vt.'],
    simple: 'Keep out of sight.', suggestion: 'Hide the key.', explanation: 'Keep something unseen.',
    examples: ['Hide the key.'], casual: 'Keep it hidden.', similar: [],
    chinese: { meaning: 'Hidden', explanation: 'Hidden' } };
  const text = node => typeof node === 'string' ? node : Array.isArray(node)
    ? node.map(text).join('') : node?.children ? text(node.children) : '';
  const nodes = node => !node || typeof node !== 'object' ? [] : Array.isArray(node)
    ? node.flatMap(nodes) : [node, ...nodes(node.children)];
  for (const [change, pastTense, pastParticiple] of [
    [{ verbForms: { pastTense: ['hid'], pastParticiple: ['hidden'] } }, 'hid', 'hidden'],
    [{ headword: 'learn', partsOfSpeech: ['v.'], verbForms: { pastTense: ['learned', 'learnt'], pastParticiple: ['learned', 'learnt'] } }, 'learned / learnt', 'learned / learnt'],
    [{ headword: 'can', partsOfSpeech: ['modal'], verbForms: { pastTense: ['could'], pastParticiple: [] } }, 'could', null],
    [{}, null, null],
    [{ partsOfSpeech: ['n.'], verbForms: { pastTense: ['hid'], pastParticiple: ['hidden'] } }, null, null],
    [{ verbForms: { pastTense: 'hid', pastParticiple: ['hidden'] } }, null, null],
  ]) {
    const result = parse(JSON.stringify({ ...base, ...change }), base.headword);
    const tree = render({ result, input: result.headword, complete: true });
    const metadata = tree.children.find(node => node?.props?.className === 'fish-tools');
    for (const [label, copyLabel, expected] of [['Past', 'Past tense', pastTense], ['Past participle', 'Past participle', pastParticiple]]) {
      const field = nodes(tree).find(node => node.props?.['aria-description'] === 'Copy ' + copyLabel);
      assert.equal(Boolean(field), Boolean(expected));
      if (!field) continue;
      assert(nodes(metadata).includes(field));
      assert.equal(text(field), label + ': ' + expected);
      field.props.onClick({ detail: 0 });
      assert.equal(writes.pop(), expected);
      assert(text(tree).indexOf('/haɪd/') < text(tree).indexOf(label + ':'));
    }
    if (pastTense && pastParticiple) assert(text(metadata).includes('Past: ' + pastTense + ' · Past participle: ' + pastParticiple));
    else assert(!text(metadata).includes(' · '));
  }
});
