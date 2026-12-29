const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readFileSync } = require('node:fs');
const { transformSync } = require('esbuild');
require.extensions['.ts'] = (module, filename) => module._compile(transformSync(
  readFileSync(filename, 'utf8'), { loader: 'ts', format: 'cjs' }).code, filename);
const { word } = require('./fixtures/learning.cjs');
const { readVerbForms } = require('../shared/learning/verb-forms.cjs');
const { createLessonPreview } = require('../shared/learning/lesson-preview.cjs');
const { parseLearningResult, learningInstructions, learningResultSchema } = require('../apps/service/src/app/services/learning/learning-result.ts');
const { readLearningResult, readLessonPreview } = require('../apps/web/src/app/features/learn/learning-result.ts');
const { Value } = require('@sinclair/typebox/value');
const cases = [
  ['hide', ['vt.'], ['hid'], ['hidden']],
  ['go', ['vi.'], ['went'], ['gone']],
  ['walk', ['v.'], ['walked'], ['walked']],
  ['stop', ['verb'], ['stopped'], ['stopped']],
  ['study', ['transitive verb'], ['studied'], ['studied']],
  ['learn', ['vt.', 'vi.'], ['learned', 'learnt'], ['learned', 'learnt']],
  ['be', ['auxiliary verb'], ['was', 'were'], ['been']],
  ['can', ['modal verb'], ['could'], []],
  ['went', ['vi.'], ['went'], ['gone']],
];

test('regular, irregular, alternate and defective verb forms survive validation and saved reads', () => {
  for (const [headword, partsOfSpeech, pastTense, pastParticiple] of cases) {
    const forms = { pastTense, pastParticiple };
    const raw = { ...word(headword), partsOfSpeech, verbForms: forms };
    const result = parseLearningResult(JSON.stringify(raw), headword);
    assert(Value.Check(learningResultSchema, result));
    assert.deepEqual(result.verbForms, forms);
    assert.deepEqual(readLearningResult(JSON.stringify(raw)).verbForms, forms);
    assert.deepEqual(readLearningResult(JSON.stringify(result)).verbForms, forms);
    assert.equal(result.ipa, raw.ipa);
    assert.equal(result.suggestion, raw.suggestion);
  }
  assert.deepEqual(readVerbForms('word', ['v.'], {
    pastTense: [' learned ', 'learned', 'learnt'], pastParticiple: ['learned', 'learnt', 'learnt'],
  }), { pastTense: ['learned', 'learnt'], pastParticiple: ['learned', 'learnt'] });
  assert.equal(learningInstructions, readFileSync(require.resolve('../apps/web-service/learning.txt'), 'utf8').trim());
  assert.match(learningInstructions, /hide = hid \/ hidden/);
  assert.match(learningInstructions, /Never invent a missing form/);
});

test('non-verbs, uncertain labels, missing legacy data and malformed optional forms stay usable without rows', () => {
  const forms = { pastTense: ['opened'], pastParticiple: ['opened'] };
  for (const [kind, partsOfSpeech] of [['word', ['n.']], ['word', ['adj.']], ['word', []],
    ['word', undefined], ['phrase', ['verb phrase']], ['sentence', ['v.']], ['interpretation', ['v.']]]) {
    const raw = { ...word('open'), kind, partsOfSpeech, verbForms: forms };
    assert.equal(parseLearningResult(JSON.stringify(raw), 'open').verbForms, null);
    assert.equal(readLearningResult(JSON.stringify(raw)).verbForms, null);
  }
  for (const verbForms of [undefined, null, 'hid / hidden', [], {},
    { pastTense: ['hid'] }, { pastTense: 'hid', pastParticiple: ['hidden'] },
    { pastTense: [''], pastParticiple: ['hidden'] }, { pastTense: [3], pastParticiple: ['hidden'] },
    { pastTense: ['x'.repeat(81)], pastParticiple: ['hidden'] },
    { pastTense: Array(7).fill('hid'), pastParticiple: ['hidden'] },
    { pastTense: ['\u6c49'], pastParticiple: ['hidden'] },
    { pastTense: ['hid\n'], pastParticiple: ['hidden'] }, { pastTense: [], pastParticiple: [] }]) {
    const raw = { ...word('hide'), partsOfSpeech: ['vt.'], verbForms };
    assert.equal(parseLearningResult(JSON.stringify(raw), 'hide').verbForms, null);
    assert.equal(readLearningResult(JSON.stringify(raw)).verbForms, null);
  }
});

test('streaming waits for the complete forms object and complete verb classification in either order', () => {
  for (const swapped of [false, true]) {
    const snapshots = [];
    const project = createLessonPreview('hide', text => {
      const preview = readLessonPreview(text);
      assert.ok(preview);
      snapshots.push(preview);
    });
    const start = '{"kind":"word","headword":"hide",';
    const forms = '"verbForms":{"pastTense":["hid"],"pastParticiple":["hidden"]}';
    const parts = '"partsOfSpeech":["vt."]';
    const output = start + (swapped ? forms + ',' + parts : parts + ',' + forms) + '}';
    const ready = output.length - 1;
    for (let i = 1; i < ready; i++) project(output.slice(0, i));
    assert(snapshots.every(preview => preview.verbForms === null));
    project(output);
    assert.deepEqual(snapshots.at(-1).verbForms, { pastTense: ['hid'], pastParticiple: ['hidden'] });
  }
});
