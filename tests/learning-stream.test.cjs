const assert = require('node:assert/strict');
const { test } = require('node:test');
const { word, sentence } = require('./fixtures/learning.cjs');
const { createLessonPreview } = require('../shared/learning/lesson-preview.cjs');

function stream(value, secrets = []) {
  const snapshots = [];
  const preview = createLessonPreview(value.headword, text => snapshots.push(JSON.parse(text)), secrets);
  const output = '\x60\x60\x60json\n' + JSON.stringify(value).replace('👋', '\\ud83d\\udc4b') + '\n\x60\x60\x60';
  for (let i = 1; i <= output.length; i++) preview(output.slice(0, i));
  return snapshots;
}

test('fragmented fields, escaped strings, word parts and individual examples arrive before completion', () => {
  const value = { ...word(), suggestion: 'Say "hello, {x}"\\\n👋', examples: ['First.', 'Second.'] };
  const snapshots = stream(value);
  assert(snapshots.some(x => x.headword === 'rein' && !x.suggestion));
  assert(snapshots.some(x => x.suggestion === 'Say "hel'));
  assert(snapshots.some(x => x.mnemonic?.parts.length === 2 && !x.examples.length));
  assert(snapshots.some(x => x.examples.join(' ') === 'First. Sec'));
  assert.equal(snapshots.at(-1).suggestion, value.suggestion);
  assert.deepEqual(snapshots.at(-1).examples, value.examples);
  assert(!snapshots.some(x => 'chinese' in x || 'scene' in x || 'wordParts' in x || 'etymology' in x));
});

test('vocabulary and sentence previews keep their distinct contracts and suppress secrets', () => {
  const key = 'sk-private-test-token';
  const phrase = stream({ ...word(), kind: 'phrase', headword: 'take care of', suggestion: 'Try ' + key }, [key]);
  assert(phrase.length > 0);
  assert(!JSON.stringify(phrase).includes('sk-'));
  const preview = stream({ ...word(), kind: 'phrase', headword: 'take care of' }).at(-1);
  assert(preview.examples.length && !preview.ipa && !preview.mnemonic);
  const full = stream({ ...sentence(), explanation: '\u6c49' });
  assert(full.length > 0);
  assert(full.every(x => !x.explanation && !x.examples.length && !x.mnemonic && !x.ipa));
  assert.throws(() => createLessonPreview('', () => {})('x'.repeat(100001)));
});

test('grammar previews never publish a partial list or guess a label from a prefix', () => {
  const updates = [];
  const project = createLessonPreview('open', text => updates.push(JSON.parse(text)));
  const start = '{"kind":"word","headword":"open","partsOfSpeech":["vt.", "vi';
  project(start);
  assert.deepEqual(updates.at(-1).partsOfSpeech, []);
  project(start + '."],"ipa":"/');
  assert.deepEqual(updates.at(-1).partsOfSpeech, ['vt.', 'vi.']);
  assert.deepEqual(stream({ ...word(), partsOfSpeech: ['noun phrase'] }).at(-1).partsOfSpeech, []);
});

test('grammar aliases normalize to the same labels on a second pass', () => {
  const { readPartsOfSpeech, partNames } = require('../shared/learning/parts-of-speech.cjs');
  for (const [label, name] of Object.entries(partNames)) {
    const kind = name.includes('phrase') || name === 'phrasal verb' ? 'phrase' : 'word';
    assert.deepEqual(readPartsOfSpeech(kind, [name, label]), [label]);
    assert.deepEqual(readPartsOfSpeech(kind, [label]), [label]);
  }
  assert.deepEqual(readPartsOfSpeech('word', 'v.t. / v.i.'), ['vt.', 'vi.']);
  assert.deepEqual(readPartsOfSpeech('word', ['auxiliary', 'aux v']), ['aux.']);
  assert.deepEqual(readPartsOfSpeech('phrase', 'adverbial phrase'), ['adv. phr.']);
});
