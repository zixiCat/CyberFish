import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import grammar from '../worker/parts-of-speech.cjs';

const client = readFileSync(new URL('../client/learning.js', import.meta.url), 'utf8');
test('sentence lessons omit speech for both providers while completed vocabulary retains it', () => {
  for (const speech of [true, false]) {
    const render = runInNewContext(client + '\nLearningResult', {
      ...grammar, useCapabilities: () => ({ learning: true, speech }),
      React: { useRef: () => ({}) }, useSetState: initial => [initial],
      messageApi: { useMessage: () => [{}] }, Button: 'Button', HostedSpeech: 'HostedSpeech',
      displayWordParts: () => null, h: (type, props, ...children) => ({ type, props, children }),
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
