const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readFileSync } = require('node:fs');
const { mkdtemp, rm, writeFile, readFile } = require('node:fs/promises');
const { createHash } = require('node:crypto');
const path = require('node:path');
const os = require('node:os');
const { transformSync } = require('esbuild');
require.extensions['.ts'] = (module, filename) => module._compile(transformSync(readFileSync(filename, 'utf8'), { loader: 'ts', format: 'cjs' }).code, filename);
const { word, sentence, gif } = require('./fixtures/learning.cjs');
const { parseLearningResult, learningInstructions } = require('../apps/service/src/app/services/learning/learning-result.ts');
const { readLearningImageOptions } = require('../apps/service/src/app/services/learning/image-options.ts');
const { loopingGif } = require('../shared/learning/gif-loop.cjs');
const { inspectLearningGif } = require('../apps/service/src/app/services/learning/gif.ts');
const { createLearningImageJobs } = require('../apps/service/src/app/services/learning/image-jobs.ts');
const { readLearningResult, readLessonPreview } = require('../apps/web/src/app/features/learn/learning-result.ts');

test('word and sentence results have one English-first contract, real corrections, and isolated Chinese', () => {
  for (const input of ['reinforce', 'monopoly']) {
    const result = parseLearningResult(JSON.stringify({ ...word(input), correction: input }), input);
    assert.equal(result.correction, null);
    assert.equal(result.kind, 'word');
    assert.ok(readLearningResult(JSON.stringify(result)));
  }
  const result = parseLearningResult(JSON.stringify({ ...sentence(), ipa: '/wrong/', wordParts: 'wrong' }), 'She go to work.');
  assert.equal(result.correction, 'She goes to work.');
  assert.equal(result.ipa, null);
  assert.equal(result.mnemonic, null);
  assert.match(learningInstructions, /Do not invent etymology/);
  for (const invalid of ['not json', '{}', JSON.stringify({ ...word(), explanation: '\u52a0\u56fa' })]) {
    assert.throws(() => parseLearningResult(invalid, 'reinforce'));
    assert.equal(readLearningResult(invalid), null);
  }
});

test('multiword vocabulary keeps its examples and scene across the service and saved result reader', () => {
  for (const headword of ['get rid of', 'take care of', 'in the long run']) {
    const source = { ...word(), kind: 'phrase', headword, examples: ['A practical use of ' + headword + '.'] };
    assert.ok(learningInstructions.includes(headword));
    const result = parseLearningResult(JSON.stringify(source), headword);
    assert.equal(result.kind, 'phrase');
    assert.equal(result.mnemonic, null);
    assert.equal(result.ipa, null);
    assert.deepEqual(readLearningResult(JSON.stringify(result)), result);
    assert.deepEqual(result.examples, source.examples);
    assert.throws(() => parseLearningResult(JSON.stringify({ ...source, examples: [] }), headword), /incomplete/);
  }
  const full = 'I want to get rid of these old clothes.';
  const result = parseLearningResult(JSON.stringify({ ...sentence(), suggestion: full }), full);
  assert.equal(result.kind, 'sentence');
  assert.deepEqual(result.examples, []);
});

test('examples are required for words and ignored for sentences and interpretations in both new and saved results', () => {
  for (const kind of ['sentence', 'interpretation']) {
    for (const examples of [undefined, [], ['Stale example.']]) {
      const raw = JSON.stringify({ ...sentence(), kind, examples });
      for (const result of [parseLearningResult(raw, 'She go to work.'), readLearningResult(raw)]) {
        assert.equal(result.kind, kind);
        assert.deepEqual(result.examples, []);
        assert.equal(result.correction, sentence().correction);
      }
    }
  }
  const valid = word();
  const parsed = parseLearningResult(JSON.stringify(valid), valid.headword);
  assert.deepEqual(readLearningResult(JSON.stringify(parsed)).examples, valid.examples);
  assert.throws(() => parseLearningResult(JSON.stringify({ ...valid, examples: [] }), valid.headword), /incomplete/);
});

test('GIF defaults use high image planning independently of quality and respect explicit selections', () => {
  const settings = readLearningImageOptions({});
  assert.deepEqual(settings, { enabled: true, model: 'gpt-image-2.6-sunburst', size: 'auto', quality: 'high', complexity: 'high', frame_count: 9, frame_duration_ms: 200 });
  for (const complexity of ['low', 'medium']) {
    assert.deepEqual(readLearningImageOptions({ LEARN_IMAGE_COMPLEXITY: complexity }), { ...settings, complexity });
  }
  assert.equal(settings.reasoning, undefined);
  for (const invalid of [{ LEARN_IMAGE_SIZE: '256x256' }, { LEARN_IMAGE_COMPLEXITY: 'none' }, { LEARN_IMAGE_FRAMES: '100' }]) {
    assert.throws(() => readLearningImageOptions(invalid));
  }
});

test('verified origin chunks cover reinforce and monopoly completely, even with missing or partial provider clues', () => {
  for (const [headword, expected] of [
    ['reinforce', [['re-', 'again'], ['inforce', 'strengthen; older enforce']]],
    ['monopoly', [['mono-', 'one'], ['-poly', 'selling; Greek pōlein']]],
  ]) {
    for (const wordParts of [undefined, null, 'A paragraph naming only some roots.',
      { kind: 'origin', parts: [{ chunk: 're-', meaning: 'again' }, { chunk: 'force', meaning: 'strength' }] }]) {
      const source = { ...word(headword), wordParts };
      const result = parseLearningResult(JSON.stringify(source), headword);
      assert.deepEqual(result.mnemonic.parts.map(part => [part.chunk, part.meaning]), expected);
      assert.equal(result.mnemonic.parts.map(part => part.chunk.replace(/-/g, '')).join(''), headword);
      assert.ok(readLearningResult(JSON.stringify(result)));
      assert.equal(result.scene, source.scene, 'image scene survives without a memory association');
    }
  }
  assert.match(learningInstructions, /spell the ENTIRE headword/);
  assert.match(learningInstructions, /one compact mnemonic/);
  assert.doesNotMatch(learningInstructions, /wordParts/);
});

test('hypothetical has a complete teaching guide on fresh and legacy lookups without changing the saved input', () => {
  const expected = { kind: 'guide', sense: 'based on a supposition', parts: [
    { chunk: 'hypo-', meaning: 'under' }, { chunk: '-thet-', meaning: 'put/place' },
    { chunk: '-ical', meaning: 'relating to' },
  ] };
  for (const wordParts of [undefined, null, 'No established origin supplied.', { kind: 'origin', parts: expected.parts.slice(0, 2) }]) {
    const source = { ...word('Hypothetical'), wordParts };
    const raw = JSON.stringify(source);
    const server = parseLearningResult(raw, source.headword);
    for (const result of [server, readLearningResult(raw), readLearningResult(JSON.stringify(server))]) {
      assert.deepEqual(result.mnemonic, expected);
      assert.equal(result.scene, source.scene);
      assert.deepEqual(result.examples, source.examples);
    }
    assert.equal(JSON.stringify(source), raw);
  }
});

test('normalize structured glosses, boundary dashes and regular spelling changes beyond the reviewed entries', () => {
  for (const [headword, kind, chunks, glosses, expected] of [
    ['biography', 'guide', [' bio‑ ', '−graphy'], ['life', 'writing'], ['bio-', '-graphy']],
    ['unusable', 'morphology', ['un-', 'use', '-able'], ['not', 'put to work', 'can be'], ['un-', 'us-', '-able']],
    ['laziness', 'morphology', ['lazy', '-ness'], ['avoiding work', 'state of being'], ['lazi-', '-ness']],
    ['well‑known', 'morphology', ['well', 'known'], ['widely', 'recognized'], ['well', 'known']],
  ]) {
    const wordParts = {
      kind: kind.toUpperCase(), origin: null, sense: '   a   short   explanation   ',
      parts: chunks.map((part, i) => ({ part, gloss: ' ' + glosses[i] + ' ', extra: 'ignored' })),
    };
    const raw = JSON.stringify({ ...word(headword), wordParts });
    const server = parseLearningResult(raw, headword);
    for (const result of [server, readLearningResult(raw), readLearningResult(JSON.stringify(server))]) {
      assert.deepEqual(result.mnemonic, {
        kind, sense: 'a short explanation', parts: expected.map((chunk, i) => ({ chunk, meaning: glosses[i] })),
      });
    }
  }
});

test('fallback combines only reviewed forms and never makes a split by suffix or prefix alone', () => {
  for (const [headword, expected] of [
    ['hypothetically', ['hypo-', '-thet-', '-ical', '-ly']], ['hypothesis', ['hypo-', 'thesis']],
    ['photosynthesis', ['photo-', 'synthesis']], ['careful', ['care', '-ful']],
    ['careless', ['care', '-less']], ['kindness', ['kind', '-ness']],
    ['business', null], ['recover', null], ['resign', null], ['union', null], ['quxness', null],
  ]) {
    const raw = JSON.stringify({ ...word(headword), wordParts: null });
    for (const result of [parseLearningResult(raw, headword), readLearningResult(raw)]) {
      assert.deepEqual(result.mnemonic?.parts.map(part => part.chunk) ?? null, expected);
    }
  }
  for (const kind of ['sentence', 'interpretation']) {
    const raw = JSON.stringify({ ...sentence(), kind, headword: 'hypothetical' });
    assert.equal(parseLearningResult(raw, 'if this happens').mnemonic, null);
    assert.equal(readLearningResult(raw).mnemonic, null);
  }
});

test('structured parts require every chunk/gloss and complete spelling; legacy or missing clues keep the result usable', () => {
  const valid = { kind: 'morphology', parts: [{ chunk: 'un-', meaning: 'not' }, { chunk: 'happy', meaning: 'feeling good' }] };
  const source = { ...word(), headword: 'unhappy', wordParts: valid };
  assert.deepEqual(parseLearningResult(JSON.stringify(source), 'unhappy').mnemonic, valid);
  for (const wordParts of [undefined, null, 'un means not; happy means feeling good.',
    { ...valid, parts: valid.parts.slice(0, 1) },
    { ...valid, parts: [{ chunk: 'un-', meaning: 'not' }, { chunk: 'hap', meaning: 'feeling good' }] },
    { ...valid, parts: [{ chunk: 'un-', meaning: '' }, valid.parts[1]] },
    { ...valid, parts: [{ chunk: 'un-', meaning: 'unknown' }, valid.parts[1]] },
    { ...valid, parts: [{ chunk: 'un-', meaning: 'not \u4e0d' }, valid.parts[1]] },
    { ...valid, parts: [{ chunk: 'un-', meaning: 'An overly long dictionary essay. '.repeat(5) }, valid.parts[1]] },
  ]) {
    for (const parse of [text => parseLearningResult(text, 'unhappy'), readLearningResult]) {
      const result = parse(JSON.stringify({ ...source, wordParts, mnemonic: 'Picture a frown.' }));
      assert.ok(result);
      assert.match(result.mnemonic, /^Picture a frown\./);
      assert.equal(result.scene, source.scene);
    }
  }
  const memoryAid = { ...source, wordParts: { ...valid, kind: 'mnemonic' } };
  assert.equal(readLearningResult(JSON.stringify(memoryAid)).mnemonic.kind, 'mnemonic');
  const compound = { ...source, headword: 'well-known', wordParts: { kind: 'morphology', parts: [
    { chunk: 'well-', meaning: 'to a high degree' }, { chunk: 'known', meaning: 'recognized' },
  ] } };
  assert.deepEqual(parseLearningResult(JSON.stringify(compound), 'well-known').mnemonic, compound.wordParts);
  assert.deepEqual(readLearningResult(JSON.stringify(compound)).mnemonic, compound.wordParts);
  assert.equal(parseLearningResult(JSON.stringify({ ...source, headword: 'constructor', wordParts: null }), 'constructor').mnemonic, null);
  assert.equal(readLearningResult('{"kind":"word","wordParts":'), null);
});

test('memory cues survive fragmented streaming, validation and saved reads without invented origins', () => {
  const { createLessonPreview } = require('../shared/learning/lesson-preview.cjs');
  const { displayMnemonic } = require('../shared/learning/word-parts.cjs');
  const aid = (parts, sense) => ({ kind: 'mnemonic', parts: parts.map(([chunk, meaning]) => ({ chunk, meaning })), sense });
  const nonce = aid([['N', 'number'], ['once', 'one time']], 'a value used only once');
  const island = aid([['is', 'is'], ['land', 'dry ground']], 'land surrounded by water');
  const went = aid([['went', 'yesterday I went home']], 'past of go');
  assert.equal(learningInstructions, readFileSync(require.resolve('../apps/web-service/learning.txt'), 'utf8').trim());
  assert.match(learningInstructions, /whole-word mnemonic/);
  for (const [headword, simple, wordParts, expected] of [
    ['nonce', 'A one-use value', null, nonce],
    ['Nonce', 'A unique value', { ...nonce, kind: 'origin', origin: 'An acronym.' }, nonce],
    ['nonce', 'For a particular occasion', null, { kind: 'mnemonic', parts: [{ chunk: 'nonce', meaning: 'just for this occasion' }] }],
    ['island', 'Land surrounded by water', { ...island, origin: 'Invented history' }, island],
    ['went', 'Past of go', went, went],
    ['went', 'Past of go', { kind: 'mnemonic', parts: [], sense: 'Yesterday I went home before the sun went down' },
      { kind: 'mnemonic', parts: [{ chunk: 'went', meaning: 'Yesterday I went home before the sun went down' }] }],
    ['resign', 'To quit a job', { kind: 'morphology', parts: [{ chunk: 're-', meaning: 'again' }, { chunk: 'sign', meaning: 'write your name' }] }, null],
    ['owl', 'A nocturnal bird', { kind: 'mnemonic', parts: [{ chunk: 'owl', meaning: 'No reliable split for this meaning.' }] }, null],
  ]) {
    const raw = JSON.stringify({ ...word(headword), simple, wordParts, scene: 'Picture the action.' });
    const snapshots = [];
    const project = createLessonPreview(headword, text => snapshots.push(readLessonPreview(text)));
    for (let i = 1; i <= raw.length; i++) project(raw.slice(0, i));
    const result = parseLearningResult(raw, headword);
    for (const lesson of [snapshots.at(-1), result, readLearningResult(raw), readLearningResult(JSON.stringify(result))]) {
      assert.deepEqual(lesson.mnemonic, expected);
    }
    if (expected) {
      const shown = snapshots.filter(item => item.mnemonic);
      assert.ok(shown.length && !shown[0].examples.length);
      shown.forEach(item => assert.deepEqual(item.mnemonic, expected));
    } else {
      assert.equal(displayMnemonic(snapshots.at(-1)), null);
      const cue = displayMnemonic(result);
      assert.deepEqual(cue.parts, [{ chunk: headword, meaning: result.scene }]);
      assert.equal(result.mnemonic, null);
    }
  }
});

test('the same mnemonic survives completed stream fields, service validation and saved reads', () => {
  const { createLessonPreview } = require('../shared/learning/lesson-preview.cjs');
  const { displayMnemonic } = require('../shared/learning/word-parts.cjs');
  const parts = { kind: 'morphology', parts: [
    { chunk: 'rain', meaning: 'falling water' }, { chunk: 'coat', meaning: 'outer layer' },
  ], sense: 'a coat that keeps you dry' };
  const cue = 'Picture drops sliding off your sleeves.';
  const { wordParts: _, ...base } = word('raincoat');
  for (const [fields, expected] of [
    [{ mnemonic: { ...parts, cue } }, { ...parts, cue }],
    [{ etymology: parts }, parts],
    [{ mnemonic: { kind: 'origin', parts: [] }, etymology: parts }, parts],
    [{ mnemonic: { ...parts, origin: 'Etymology: A saved note.' } }, { ...parts, origin: 'A saved note.' }],
    [{ wordParts: parts, mnemonic: cue }, { ...parts, cue }],
    [{ wordParts: parts, mnemonic: 'Mnemonic: A coat that keeps you dry!' }, parts],
    [{ wordParts: parts, etymology: 'rain (falling water) + coat (outer layer)' }, parts],
    [{ etymology: 'A saved origin.', mnemonic: 'unknown' }, 'A saved origin.'],
    [{ kind: 'phrase', headword: 'take care of', mnemonic: cue }, cue],
    [{ kind: 'sentence', mnemonic: cue, etymology: parts }, null],
    [{ kind: 'interpretation', mnemonic: cue, wordParts: parts }, null],
  ]) {
    const raw = JSON.stringify({ ...base, ...fields });
    const previews = [];
    const project = createLessonPreview(base.headword, text => previews.push(readLessonPreview(text)));
    for (let i = 1; i <= raw.length; i++) project(raw.slice(0, i));
    const result = parseLearningResult(raw, base.headword);
    for (const item of [previews.at(-1), result, readLearningResult(raw), readLearningResult(JSON.stringify(result))]) {
      assert.deepEqual(item.mnemonic, expected);
      assert.ok(!('wordParts' in item || 'etymology' in item));
      assert.deepEqual(displayMnemonic(item), displayMnemonic(result));
    }
    for (const item of previews) {
      if (item.mnemonic?.cue) assert.equal(item.mnemonic.cue, cue);
      if (typeof item.mnemonic === 'string') assert.equal(item.mnemonic, expected);
    }
  }
});

test('higher planning complexity uses a separate GIF without invalidating the old animation', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'cyberfish-learning-complexity-'));
  const jobs = createLearningImageJobs(root, async () => gif());
  try {
    const low = jobs.start(readLearningImageOptions({ LEARN_IMAGE_COMPLEXITY: 'low' }), word(), 'fixture');
    await low.completion;
    const high = jobs.start(readLearningImageOptions({}), word(), 'fixture');
    await high.completion;
    assert.notEqual(low.state.key, high.state.key);
    assert.deepEqual(await jobs.read(low.state.key, false), gif());
    assert.deepEqual(await jobs.read(high.state.key, false), gif());
    assert.equal(jobs.start(readLearningImageOptions({}), word(), 'fixture'), high);
  } finally { await jobs.close(); await rm(root, { recursive: true, force: true }); }
});

test('switching Flare to Sunburst keeps other choices and separates both persisted animation caches', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'cyberfish-learning-model-'));
  const selected = { LEARN_IMAGE_MODEL: 'gpt-image-2.6-flare', LEARN_IMAGE_SIZE: '1024x1024',
    LEARN_IMAGE_QUALITY: 'medium', LEARN_IMAGE_COMPLEXITY: 'low', LEARN_IMAGE_FRAMES: '4', LEARN_IMAGE_FRAME_MS: '500' };
  const flare = readLearningImageOptions(selected);
  const sunburst = readLearningImageOptions({ ...selected, LEARN_IMAGE_MODEL: 'gpt-image-2.6-sunburst' });
  assert.deepEqual(sunburst, { ...flare, model: 'gpt-image-2.6-sunburst' });
  const models = [];
  const jobs = createLearningImageJobs(root, async options => { models.push(options.model); return gif(); });
  try {
    const old = jobs.start(flare, word(), 'fixture'); await old.completion;
    const next = jobs.start(sunburst, word(), 'fixture'); await next.completion;
    assert.equal(next.state.phase, 'complete');
    assert.notEqual(next.state.key, old.state.key);
    assert.deepEqual(models, ['gpt-image-2.6-flare', 'gpt-image-2.6-sunburst']);
    assert.ok(await jobs.read(old.state.key, false), 'old Flare image remains readable');
    assert.equal(jobs.start(flare, word(), 'fixture'), old);
    assert.equal(jobs.start(sunburst, word(), 'fixture'), next);
    const restarted = createLearningImageJobs(root, async () => { throw new Error('Both models should already be cached'); });
    try {
      for (const options of [flare, sunburst]) {
        const cached = restarted.start(options, word(), 'fixture'); await cached.completion;
        assert.equal(cached.state.phase, 'complete');
      }
    } finally { await restarted.close(); }
  } finally { await jobs.close(); await rm(root, { recursive: true, force: true }); }
});

test('GIF validation rejects still, duplicated-frame and truncated media and extracts a genuine first-frame preview', () => {
  const info = inspectLearningGif(gif());
  assert.equal(info.frames, 2);
  assert.equal(info.width, 1);
  assert.throws(() => inspectLearningGif(info.preview), /still image/);
  assert.throws(() => inspectLearningGif(gif().subarray(0, -1)), /trailer/);
  assert.throws(() => inspectLearningGif(Buffer.from('not an animation')));
  const duplicate = gif(); duplicate[duplicate.length - 4] = 0x44;
  assert.throws(() => inspectLearningGif(duplicate), /still image/);
});

test('static GIF preview preserves its original palette and graphic control without retaining the loop extension', () => {
  const original = gif(); original[22] = 1; original[25] = 1;
  const loop = Buffer.concat([Buffer.from([0x21, 0xff, 11]), Buffer.from('NETSCAPE2.0'), Buffer.from([3, 1, 0, 0, 0])]);
  const animated = Buffer.concat([original.subarray(0, 19), loop, original.subarray(19)]);
  const { preview } = inspectLearningGif(animated);
  assert.deepEqual(preview.subarray(0, 19), original.subarray(0, 19));
  assert.deepEqual(preview.subarray(19, 27), original.subarray(19, 27));
  assert.equal(preview.includes(Buffer.from('NETSCAPE2.0')), false);
  assert.deepEqual(animated, Buffer.concat([original.subarray(0, 19), loop, original.subarray(19)]), 'inspection does not alter source animation bytes');
});

test('current results omit recall and contrast while legacy clues remain readable', () => {
  assert.doesNotMatch(learningInstructions, /\b(remember|contrast)\b/i);
  for (const source of [word(), sentence()]) {
    const legacy = { ...source, mnemonic: 'Picture a bridge gaining extra braces.', remember: ['Saved tip'] };
    const current = { ...source };
    delete current.contrast;
    delete current.wordParts;
    current.mnemonic = source.wordParts;
    for (const data of [current, legacy]) {
      const parsed = parseLearningResult(JSON.stringify(data), data.headword);
      const client = readLearningResult(JSON.stringify(parsed));
      assert.ok(client);
      for (const key of ['remember', 'contrast', 'scene']) {
        assert.deepEqual(parsed[key], data[key]);
        assert.deepEqual(client[key], data[key]);
      }
    }
  }
  const partial = parseLearningResult(JSON.stringify({ ...word(), remember: 'Legacy prose' }), 'reinforce');
  assert.equal(partial.remember, undefined);
});

test('reviewed etymology agrees between server and legacy client; opaque words and phrases never gain invented origins', () => {
  for (const headword of ['approval', 'reinforce', 'monopoly']) {
    const source = { ...word(headword), wordParts: null };
    const server = parseLearningResult(JSON.stringify(source), headword);
    const client = readLearningResult(JSON.stringify(source));
    assert.deepEqual(client.mnemonic, server.mnemonic);
  }
  const approval = parseLearningResult(JSON.stringify({ ...word('approval'), wordParts: null }), 'approval');
  assert.deepEqual(approval.mnemonic.parts.map(part => part.chunk), ['approv-', '-al']);
  assert.match(approval.mnemonic.origin, /Latin approbare/);
  for (const source of [
    { ...word('qux'), wordParts: null, examples: ['Use qux as a placeholder name.'] },
    { ...sentence(), wordParts: null },
    { ...sentence(), kind: 'interpretation', headword: 'A polite greeting', wordParts: null },
  ]) {
    const result = parseLearningResult(JSON.stringify(source), source.kind === 'interpretation' ? '\u4f60\u597d' : source.headword);
    assert.equal(result.mnemonic, null);
    assert.equal(result.remember, undefined);
  }
});

test('loop metadata changes preserve frames, delays, unrelated extensions and stored bytes', () => {
  const original = gif();
  const comment = Buffer.from('21fe0b4e45545343415045322e3000', 'hex');
  const loop = Buffer.from('21ff0b4e45545343415045322e300301000000', 'hex');
  const animation = count => {
    const extension = Buffer.from(loop);
    extension.writeUInt16LE(count, 16);
    return Buffer.concat([original.subarray(0, 19), comment, extension, original.subarray(19)]);
  };
  const infinite = animation(0);
  assert.equal(loopingGif(infinite), infinite);
  const finite = animation(513);
  assert.deepEqual(Buffer.from(loopingGif(finite)), infinite);
  assert.deepEqual(finite, animation(513));
  const added = Buffer.from(loopingGif(original));
  assert.deepEqual(added, Buffer.concat([original.subarray(0, 19), loop, original.subarray(19)]));
  assert.deepEqual(inspectLearningGif(added), inspectLearningGif(original));
});

test('identical concurrent word/meaning requests share one job and completed GIFs survive service recreation', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'cyberfish-learning-'));
  let generations = 0, release;
  let markStarted;
  const started = new Promise(resolve => { markStarted = resolve; });
  const options = readLearningImageOptions({});
  const jobs = createLearningImageJobs(root, async () => { generations++; markStarted(); await new Promise(resolve => { release = resolve; }); return gif(); });
  try {
    const first = jobs.start(options, word(), 'fixture');
    const same = jobs.start(options, { ...word(), scene: 'A newly phrased scene for the same meaning.' }, 'fixture');
    assert.equal(first, same);
    await started;
    assert.equal(generations, 1);
    release(); await first.completion;
    assert.equal(first.state.phase, 'complete');
    assert.equal(first.state.frames, 2);
    assert.ok(await jobs.read(first.state.key, false));
    assert.ok(await jobs.read(first.state.key, true));
    assert.equal(await jobs.read('../escape', false), null);
    const restarted = createLearningImageJobs(root, async () => { throw new Error('Cache should prevent another request'); });
    const cached = restarted.start(options, word(), 'fixture'); await cached.completion;
    assert.equal(cached.state.phase, 'complete');
    await restarted.close();
  } finally { release?.(); await jobs.close(); await rm(root, { recursive: true, force: true }); }
});

test('full-color manga GIFs use a separate cache from earlier styles even with identical image settings', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'cyberfish-learning-recipe-'));
  const options = readLearningImageOptions({}), result = word();
  const oldKeys = ['learn-gif-v1', 'learn-gif-v2', 'learn-gif-v3'].map(version => createHash('sha256')
    .update(JSON.stringify([version, 'fixture', options, result.headword.toLowerCase(), result.simple.toLowerCase()])).digest('hex'));
  for (const key of oldKeys) await writeFile(path.join(root, key + '.gif'), gif());
  let generations = 0;
  const jobs = createLearningImageJobs(root, async () => { generations++; return gif(); });
  try {
    const fresh = jobs.start(options, result, 'fixture'); await fresh.completion;
    assert.equal(fresh.state.phase, 'complete'); assert.equal(generations, 1);
    for (const key of oldKeys) {
      assert.notEqual(fresh.state.key, key);
      assert.deepEqual(await readFile(path.join(root, key + '.gif')), gif());
      assert.deepEqual(await jobs.read(key, false), gif());
    }
    assert.deepEqual(await jobs.read(fresh.state.key, false), gif(), 'original animation bytes are not resized, re-encoded or quantized');
  } finally { await jobs.close(); await rm(root, { recursive: true, force: true }); }
});

test('failed GIFs never retry in the background and an explicit retry can recover without replacing other results', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'cyberfish-learning-failure-'));
  let calls = 0;
  const jobs = createLearningImageJobs(root, async () => { if (++calls === 1) throw { status: 403 }; return gif(); });
  const options = readLearningImageOptions({});
  try {
    const first = jobs.start(options, word(), 'fixture'); await first.completion;
    assert.equal(first.state.phase, 'error');
    assert.match(first.state.message, /GIF preview access/);
    assert.equal(jobs.start(options, word(), 'fixture'), first);
    assert.equal(calls, 1);
    const retry = jobs.start(options, word(), 'fixture', true); await retry.completion;
    assert.equal(retry.state.phase, 'complete');
    assert.equal(calls, 2);
    const differentMeaning = jobs.start(options, { ...word(), simple: 'A different contextual sense.' }, 'fixture');
    await differentMeaning.completion;
    assert.notEqual(differentMeaning.state.key, retry.state.key);
  } finally { await jobs.close(); await rm(root, { recursive: true, force: true }); }
});

test('only complete lessons qualify for media, and only projected English rows qualify for preview', () => {
  const { createLessonPreview } = require('../shared/learning/lesson-preview.cjs');
  const result = word();
  const output = JSON.stringify(result);
  const snapshots = [];
  const preview = createLessonPreview(result.headword, text => snapshots.push(text));
  preview(output.slice(0, output.indexOf('practical') + 4));
  preview(output);
  assert.equal(snapshots.length, 2);
  assert.equal(readLessonPreview(snapshots[0]).suggestion, 'Use reinforce in a prac');
  assert.equal(readLessonPreview(snapshots[0]).mnemonic, null);
  assert.equal(readLessonPreview(snapshots[1]).mnemonic.parts.length, 2);
  for (const snapshot of snapshots) assert.equal(readLearningResult(snapshot), null);
  for (const invalid of [output, output.slice(0, -1), '{"headword":"only"}']) {
    assert.equal(readLessonPreview(invalid), null);
  }
});

test('parts of speech follow the taught use through preview, service and saved lesson', () => {
  const { createLessonPreview } = require('../shared/learning/lesson-preview.cjs');
  const { learningResultSchema } = require('../apps/service/src/app/services/learning/learning-result.ts');
  const { Value } = require('@sinclair/typebox/value');
  assert.match(learningInstructions, /only if each use is taught/);
  assert.match(learningInstructions, /direct object/);
  for (const [headword, partsOfSpeech, expected, examples, kind = 'word'] of [
    ['book', ['noun'], ['n.'], ['I read a book.']],
    ['open', ['transitive verb'], ['vt.'], ['Open the door.']],
    ['open', 'VI.', ['vi.'], ['The door opened.']],
    ['open', ['verb', 'vt', 'intransitive', 'v.t.'], ['vt.', 'vi.'], ['Open the door.', 'The door opened.']],
    ['open', ['adjective'], ['adj.'], ['The door is open.']],
    ['quickly', ['ADV'], ['adv.'], ['She spoke quickly.']],
    ['Omni-', ['prefix'], ['pref.'], ['Omnidirectional means in all directions.']],
    ['take care of', 'verb_phrase', ['v. phr.'], ['I take care of our cat.'], 'phrase'],
    ['give up', ['phrasal verb'], ['phr. v.'], ['Never give up.'], 'phrase'],
    ['The door opened.', ['vi.'], [], [], 'sentence'],
    ['?', ['noun'], [], [], 'interpretation'],
    ['open', undefined, [], ['Open the door.']],
    ['open', [null, {}, 'constructor', '<script>', 'word', 'noun phrase'], [], ['Open the door.']],
    ['give up', ['phrase', 'noun'], [], ['Never give up.'], 'phrase'],
  ]) {
    const { kind: _kind, headword: _headword, ...rest } = word(headword);
    const raw = JSON.stringify({ kind, headword, partsOfSpeech, ...rest,
      wordParts: null, simple: examples[0] || headword, explanation: examples.join(' ') || headword, examples });
    const lesson = parseLearningResult(raw, headword);
    assert.deepEqual(lesson.partsOfSpeech, expected);
    assert.deepEqual(readLearningResult(raw).partsOfSpeech, expected);
    assert.deepEqual(readLearningResult(JSON.stringify(lesson)).partsOfSpeech, expected);
    assert(Value.Check(learningResultSchema, lesson));
    assert(!Value.Check(learningResultSchema, { ...lesson, partsOfSpeech: ['nonsense'] }));
    const snapshots = [];
    const preview = createLessonPreview(headword, text => snapshots.push(readLessonPreview(text)));
    for (let i = 1; i <= raw.length; i++) preview(raw.slice(0, i));
    assert.deepEqual(snapshots.at(-1).partsOfSpeech, expected);
    if (expected.length) assert(snapshots.some(s => !s.simple && s.partsOfSpeech.length));
    for (const s of snapshots) if (s.partsOfSpeech.length) assert.deepEqual(s.partsOfSpeech, expected);
  }
});
