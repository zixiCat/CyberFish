const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { test } = require('node:test');
const vm = require('node:vm');
const { transformSync } = require('esbuild');
const { word, sentence } = require('./fixtures/learning.cjs');
const verbFormsModule = require('../shared/learning/verb-forms.cjs');
const compiled = name => transformSync(readFileSync(require.resolve('../apps/web/src/app/features/learn/' + name), 'utf8'), { loader: name.endsWith('tsx') ? 'tsx' : 'ts', jsx: 'automatic', format: 'cjs' }).code;
const resultCode = compiled('learn-result.tsx');
const hookCode = compiled('use-memory-gif.ts');
const nodes = tree => !tree || typeof tree !== 'object' ? [] : [tree, ...[tree.props?.children].flat(Infinity).flatMap(nodes)];
const plain = node => typeof node === 'string' ? node : Array.isArray(node)
  ? node.map(plain).join('') : node?.props ? plain(node.props.children) : '';
const load = (code, context) => { const module = { exports: {} }; vm.runInNewContext(code, { module, exports: module.exports, ...context }); return module.exports; };
const partsModule = load(compiled('word-parts.ts'), {
  require: require('node:module').createRequire(require.resolve('../apps/web/src/app/features/learn/word-parts.ts')),
});
const { readLearningResult, readLessonPreview } = load(compiled('learning-result.ts'), { require: name => {
  if (name === './word-parts') return partsModule;
  if (name.endsWith('/verb-forms.cjs')) return verbFormsModule;
  throw new Error(name);
} });

const copyTarget = (tree, label) => nodes(tree).find(node => node.props?.['aria-description'] === 'Copy ' + label);
const click = { detail: 0 };
function resultFixture(result = word(), options = {}) {
  result = (options.preview ? readLessonPreview : readLearningResult)(JSON.stringify(result));
  assert.ok(result);
  let state = { revealed: false }, copied, spoken;
  const feedback = [], writes = [];
  const selection = { isCollapsed: true };
  const copyHook = load(compiled('use-result-copy.ts'), {
    window: { getSelection: () => selection },
    require: name => {
      assert.equal(name, 'react'); return { useRef: current => ({ current }) };
    },
  });
  const component = load(resultCode, {
    navigator: { clipboard: { writeText: async text => { if (options.denied) throw Error('Denied'); writes.push(text); copied = text; } } },
    require: name => {
      if (name === 'react/jsx-runtime') return { jsx: (type, props, key) => ({ type, props, key }), jsxs: (type, props, key) => ({ type, props, key }) };
      if (name === 'react') return { useId: () => 'chinese-fixture' };
      if (name === 'react-use') return { useSetState: () => [state, update => { state = { ...state, ...update }; }] };
      if (name === 'antd') return { Button: 'Button', message: { useMessage: () => [{ success() { feedback.push('success'); }, error() { feedback.push('error'); } }, null] } };
      if (name === './word-parts') return partsModule;
      if (name.endsWith('/verb-forms.cjs')) return verbFormsModule;
      if (name === './copy-highlight') return { attachCopyHighlight: 'highlight' };
      if (name === './use-result-copy') return copyHook;
      if (name.endsWith('/use-speech-playback')) return { useSpeechPlayback: (_id, _error, preload) => {
        options.onPreload?.(preload);
        return { speak(text) { spoken = text; }, activeText: null, loading: false };
      } };
      if (name.endsWith('/speech-playback-button')) return { SpeechPlaybackButton: 'SpeechPlaybackButton' };
      if (name === './memory-gif') return { MemoryGif: 'MemoryGif' };
      throw new Error('Unexpected import: ' + name);
    },
  });
  const render = () => component.LearnResult({ result, entryId: 'entry-one', input: 'reinforce', imageReady: options.imageReady });
  return { render, copied: () => copied, spoken: () => spoken, feedback, writes, selection };
}

test('a committed early scene mounts the native GIF while speech and reveal still await the full lesson', () => {
  const { chinese: _hidden, scene: _scene, ...preview } = word();
  for (const imageReady of [false, true]) {
    let preloaded;
    const fixture = resultFixture(preview, { preview: true, imageReady, onPreload: value => { preloaded = value; } });
    const tree = fixture.render();
    assert.equal(nodes(tree).filter(n => n.type === 'MemoryGif').length, imageReady ? 1 : 0);
    assert.equal(preloaded, undefined);
    assert(!nodes(tree).some(n => n.type === 'SpeechPlaybackButton' || n.props?.['aria-controls']));
  }
});

test('a single decorative layer targets only copied values', async () => {
  const f = resultFixture(), tree = f.render();
  const layers = nodes(tree).filter(node => node.props?.ref === 'highlight');
  assert.equal(layers.length, 1);
  assert.equal(layers[0].props['aria-hidden'], 'true');
  assert.match(layers[0].props.className, /pointer-events-none/);
  const target = copyTarget(tree, 'suggestion').props;
  assert.equal(target['data-copy-target'], true);
  await target.onClick(click);
  const highlighted = nodes(copyTarget(tree, 'suggestion')).filter(n => n.props?.['data-copy-value']);
  assert.deepEqual(highlighted.map(n => n.props.children), [f.copied()]);
  assert.equal(nodes(tree).find(n => n.type === 'SpeechPlaybackButton').props['data-copy-target'], undefined);
});

test('each example and the heading share the list of highlighted copy values', async () => {
  const f = resultFixture({ ...word(), examples: ['First.', 'Second.'] }), tree = f.render();
  const section = nodes(tree).find(n => n.props?.['data-copy-group']);
  const items = nodes(section).filter(n => n.props?.['aria-description'] === 'Copy examples');
  assert.equal(items.length, 3);
  assert.ok(items.every(item => item.props['data-copy-target']));
  await items[1].props.onClick(click);
  const values = nodes(section).filter(n => n.props?.['data-copy-value']).map(n => n.props.children);
  assert.equal(values.join('\n'), f.copied());
});

test('Chinese text is absent initially, reveals accessibly, hides again, and a new result starts concealed', async () => {
  const f = resultFixture();
  let tree = f.render();
  assert.ok(!JSON.stringify(tree).includes(word().chinese.meaning));
  let button = nodes(tree).find(node => node.props?.['aria-controls'] === 'chinese-fixture');
  assert.equal(button.props['aria-expanded'], false);
  assert.equal(nodes(tree).find(node => node.props?.id === 'chinese-fixture').props.hidden, true);
  button.props.onClick(); tree = f.render();
  assert.ok(JSON.stringify(tree).includes(word().chinese.meaning));
  button = nodes(tree).find(node => node.props?.['aria-controls'] === 'chinese-fixture');
  assert.equal(button.props['aria-expanded'], true);
  button.props.onClick();
  assert.ok(!JSON.stringify(f.render()).includes(word().chinese.meaning));
  assert.ok(!JSON.stringify(resultFixture(word('monopoly')).render()).includes(word().chinese.meaning));
  const copy = copyTarget(f.render(), 'IPA');
  await copy.props.onClick(click); assert.equal(f.copied(), word().ipa);
  assert.ok(JSON.stringify(f.render()).includes('No correction needed.'));
});

test('clickable result text copies only its field, keeps audio separate and reports clipboard failure', async () => {
  const result = { ...word(), examples: ['One.', 'Two.'] };
  const f = resultFixture(result), tree = f.render();
  assert.equal(nodes(tree).filter(n => n.type === 'Button').length, 1, 'only the reveal control remains');
  for (const [label, value] of Object.entries({
    original: 'reinforce', corrected: 'No correction needed.', suggestion: result.suggestion, casual: result.casual,
    similar: result.similar.join(' · '), simple: result.simple, explanation: result.explanation, IPA: result.ipa,
  })) {
    const target = copyTarget(tree, label).props;
    assert.equal(target.role, 'button');
    assert.equal(target.tabIndex, 0);
    const event = { button: 0, isPrimary: true, clientX: 12, clientY: 8, timeStamp: 30, detail: 1 };
    target.onPointerDown(event);
    await target.onClick({ ...event, timeStamp: 90 });
    assert.equal(f.copied(), value);
  }
  await nodes(tree).find(n => n.type === 'li').props.children.props.onClick(click);
  assert.equal(f.copied(), 'One.\nTwo.');
  assert.equal(f.spoken(), undefined);
  nodes(tree).find(n => n.type === 'SpeechPlaybackButton').props.onClick();
  assert.equal(f.spoken(), 'reinforce');
  assert.equal(f.writes.length, 9);
  assert.equal(copyTarget(tree, 'meaning'), undefined);
  nodes(tree).find(n => n.props?.['aria-controls']).props.onClick();
  await copyTarget(f.render(), 'meaning').props.onClick(click);
  assert.equal(f.copied(), result.chinese.meaning);
  const denied = resultFixture(result, { denied: true });
  await copyTarget(denied.render(), 'simple').props.onClick(click);
  assert.deepEqual(denied.feedback, ['error']);
  assert.equal(denied.writes.length, 0);
});

test('selection, drag, long press and cancellation suppress copying; Enter and Space activate once', async () => {
  const f = resultFixture();
  const target = copyTarget(f.render(), 'original').props;
  const down = { button: 0, isPrimary: true, clientX: 20, clientY: 20, timeStamp: 10 };
  const release = { ...down, detail: 1, timeStamp: 80 };
  target.onPointerDown(down); f.selection.isCollapsed = false; await target.onClick(release);
  f.selection.isCollapsed = true;
  target.onPointerDown(down); target.onPointerMove({ ...down, clientX: 48 }); await target.onClick(release);
  target.onPointerDown(down); await target.onClick({ ...release, timeStamp: 800 });
  target.onPointerDown(down); await target.onClick({ ...release, clientY: 62 });
  for (const cancel of ['onPointerCancel', 'onContextMenu', 'onDragStart']) {
    target.onPointerDown(down); target[cancel](); await target.onClick(release);
  }
  assert.deepEqual(f.writes, []);
  for (const key of ['Enter', ' ']) {
    let prevented = false;
    const event = { key, nativeEvent: {}, preventDefault() { prevented = true; } };
    await target.onKeyDown(event);
    assert.equal(prevented, true);
    await target.onKeyDown({ ...event, repeat: true });
    await target.onKeyDown({ ...event, nativeEvent: { isComposing: true } });
  }
  assert.deepEqual(f.writes, ['reinforce', 'reinforce']);
});

test('word chunks render bold with separate short glosses and plus signs; examples are a semantic list', async () => {
  for (const headword of ['reinforce', 'monopoly']) {
    const result = { ...word(headword), examples: ['First practical example.', 'A longer second example that should wrap on a narrow window.'] };
    const fixture = resultFixture(result), tree = fixture.render();
    const parts = nodes(tree).find(node => node.props?.['aria-label'] === 'Mnemonic');
    assert.deepEqual(nodes(parts).filter(node => node.type === 'strong').map(node => node.props.children), result.wordParts.parts.map(part => part.chunk));
    assert.equal(nodes(parts).filter(node => node.type === 'span' && node.props.children === '+').length, 1);
    for (const part of result.wordParts.parts) assert.ok(JSON.stringify(parts).includes(part.meaning));
    assert.ok(!JSON.stringify(tree).includes('Memory association'));
    assert.equal(copyTarget(tree, 'etymology'), undefined);
    assert.ok(!JSON.stringify(tree).includes('not a claim about word origins'));
    assert.equal(nodes(tree).find(node => node.type === 'MemoryGif').props.word, headword);
    const examples = nodes(tree).find(node => node.props?.['aria-label'] === 'Examples');
    assert.equal(nodes(examples).find(node => node.type === 'h3').props.children.props.children, 'Examples');
    assert.deepEqual(nodes(examples).filter(node => node.type === 'li').map(plain), result.examples);
    assert.equal(nodes(examples).filter(node => node.type === 'ul').length, 1);
    await copyTarget(tree, 'examples').props.onClick(click);
    assert.equal(fixture.copied(), result.examples.join('\n'));
    await copyTarget(tree, 'mnemonic').props.onClick(click);
    assert.equal(fixture.copied(), plain(parts).replaceAll('\u00a0', ' ').slice('Mnemonic: '.length));
  }
});

test('non-word results omit the entire examples list and copy action even with saved examples', async () => {
  for (const kind of ['sentence', 'interpretation']) {
    for (const examples of [undefined, [], ['Stale example one.', 'Stale example two.']]) {
      const result = { ...sentence(), kind, examples, mnemonic: 'Stale cue', etymology: 'Old origin' };
      const fixture = resultFixture(result), tree = fixture.render();
      assert.doesNotMatch(JSON.stringify(tree), /examples|stale example|mnemonic|etymology/i);
      assert.equal(nodes(tree).some(node => ['ul', 'li'].includes(node.type)), false);
      await copyTarget(tree, 'explanation').props.onClick(click);
      assert.equal(fixture.copied(), result.explanation);
    }
  }
});

test('legacy prose and absent parts never become guessed chunks or a memory-association section', () => {
  for (const content of [undefined, null, 'From Greek monos and polein.']) {
    const result = readLearningResult(JSON.stringify({ ...word('monopoly'), wordParts: content }));
    assert.ok(result);
    const tree = resultFixture(result).render();
    assert.deepEqual(nodes(tree).filter(node => node.type === 'strong').map(node => node.props.children), ['mono-', '-poly']);
    assert.ok(!JSON.stringify(tree).includes('How to remember'));
    assert.ok(!JSON.stringify(tree).includes('From Greek monos'));
    assert.ok(!JSON.stringify(tree).includes('Memory association'));
    assert.equal(nodes(tree).find(node => node.type === 'MemoryGif').props.word, 'monopoly');
  }
  const memoryAid = { ...word(), headword: 'unhappy', wordParts: { kind: 'mnemonic', parts: [{ chunk: 'un-', meaning: 'not' }, { chunk: 'happy', meaning: 'content' }] } };
  assert.ok(copyTarget(resultFixture(memoryAid).render(), 'mnemonic'));
});

test('one compact mnemonic follows explanation directly and removed sections stay absent for new and saved results', async () => {
  const correction = { ...word('correction'), wordParts: { kind: 'morphology', parts: [
    { chunk: 'correct', meaning: 'make right' }, { chunk: 'ion', meaning: 'action or result' },
  ] } };
  for (const source of [correction, sentence()]) {
    for (const legacy of [true, false]) {
      const result = { ...source, remember: ['Old recall tip'], contrast: 'Old comparison' };
      if (!legacy) { delete result.remember; delete result.contrast; }
      const fixture = resultFixture(result), tree = fixture.render();
      assert.doesNotMatch(JSON.stringify(tree), /How to remember|recall|contrast|Old comparison|Formation:|border-t/i);
      const rows = tree.props.children.find(child => child?.props?.children?.[0]?.type === 'h2').props.children.flat().filter(Boolean);
      const labels = rows.map(row => nodes(row).find(node => node.props?.['aria-description'])?.props['aria-description']);
      const isWord = source.kind === 'word';
      assert.deepEqual(Array.from(labels.slice(isWord ? -3 : -2)), isWord
        ? ['Copy explanation', 'Copy mnemonic', 'Copy examples']
        : ['Copy simple', 'Copy explanation']);
      if (!isWord) continue;
      const parts = nodes(tree).find(node => node.props?.['aria-label'] === 'Mnemonic');
      const inline = copyTarget(parts, 'mnemonic');
      assert.equal(inline.type, 'span');
      assert.equal(inline.props.children[0].props.children, 'Mnemonic: ');
      assert.deepEqual(nodes(parts).filter(node => node.type === 'strong').map(node => node.props.children), ['correct', 'ion']);
      await copyTarget(tree, 'mnemonic').props.onClick(click);
      assert.equal(fixture.copied(), 'correct (make right) + ion (action or result)');
    }
  }
});

test('hypothetical renders one labeled inline guide and copies the meaning with the bold parts', async () => {
  const fixture = resultFixture({ ...word('hypothetical'), wordParts: null });
  const tree = fixture.render();
  const row = copyTarget(tree, 'mnemonic');
  assert.equal(row.type, 'span');
  assert.deepEqual(nodes(row).filter(n => n.type === 'strong').map(n => n.props.children), ['hypo-', '-thet-', '-ical']);
  assert.equal(nodes(row).filter(n => n.props?.children === '+').length, 2);
  const expected = 'hypo- (under) + -thet- (put/place) + -ical (relating to) → based on a supposition';
  assert.equal(plain(row).replaceAll('\u00a0', ' '), 'Mnemonic: ' + expected);
  await row.props.onClick(click);
  assert.equal(fixture.copied(), expected);
  assert.equal(tree.props.children.filter(Boolean).at(-1).type, 'MemoryGif');
  assert.doesNotMatch(JSON.stringify(tree), /How to remember|Memory association|Contrast|No established origin/i);
  const opaque = resultFixture({ ...word('qux'), wordParts: null }).render();
  assert.equal(copyTarget(opaque, 'etymology'), undefined);
  assert.match(plain(opaque), /Mnemonic: qux.*Braces slide/);
  assert.doesNotMatch(plain(opaque), /No reliable split/);
});

test('nonce shows one compact, copyable mnemonic even in lessons saved without parts', async () => {
  const fixture = resultFixture({ ...word('nonce'), wordParts: null, simple: 'A unique value.' });
  const tree = fixture.render();
  const row = copyTarget(tree, 'mnemonic');
  assert.equal(row.props.children[0].props.children, 'Mnemonic: ');
  assert.equal(copyTarget(tree, 'etymology'), undefined);
  assert.deepEqual(nodes(row).filter(n => n.type === 'strong').map(n => n.props.children), ['N', 'once']);
  await row.props.onClick(click);
  assert.equal(fixture.copied(), 'Think N (number) + once (one time) → a value used only once');
  assert.equal(nodes(tree).filter(n => n.type === 'MemoryGif').length, 1);
});

test('approval gains useful etymology in old results; the GIF is last even after Chinese is revealed', async () => {
  const fixture = resultFixture({ ...word('approval'), wordParts: null });
  let tree = fixture.render();
  assert.deepEqual(nodes(tree).filter(node => node.type === 'strong').map(node => node.props.children), ['approv-', '-al']);
  assert.ok(JSON.stringify(tree).includes('Latin approbare'));
  assert.ok(!JSON.stringify(tree).includes('arrive → arrival'));
  assert.ok(!JSON.stringify(tree).includes('(origin)'));
  assert.equal(tree.props.children.filter(Boolean).at(-1).type, 'MemoryGif');
  await copyTarget(tree, 'mnemonic').props.onClick(click);
  assert.match(fixture.copied(), /Latin approbare/);
  nodes(tree).find(node => node.props?.['aria-controls'] === 'chinese-fixture').props.onClick();
  tree = fixture.render();
  assert.equal(tree.props.children.filter(Boolean).at(-1).type, 'MemoryGif');
});

test('one highlight and copy action cover distinct saved clues, repeated clues and phrase cues', async () => {
  const tip = 'Picture a bridge gaining extra braces.';
  const base = { ...word('qux'), wordParts: null };
  const phrase = { ...word(), kind: 'phrase', headword: 'take care of', mnemonic: 'Picture filling the cat’s bowl.' };
  for (const [lesson, expected] of [
    [{ ...base, etymology: 'Etymology: A saved origin.' }, 'A saved origin.'],
    [{ ...base, mnemonic: tip, etymology: 'Mnemonic: PICTURE a bridge gaining extra braces!' }, tip],
    [{ ...base, mnemonic: tip, etymology: 'A saved origin.' }, tip + ' — A saved origin.'],
    [{ ...word(), mnemonic: tip }, 're- (again) + inforce (strengthen; older enforce) → make something stronger — ' + tip],
    [phrase, phrase.mnemonic],
  ]) {
    const fixture = resultFixture(lesson), tree = fixture.render();
    const targets = nodes(tree).filter(node => node.props?.['aria-description'] === 'Copy mnemonic');
    assert.equal(targets.length, 1);
    const target = targets[0];
    const highlighted = nodes(target).filter(n => n.props?.['data-copy-value']);
    assert.equal(highlighted.length, 1);
    assert.equal(plain(highlighted[0]).replaceAll('\u00a0', ' '), expected);
    assert.equal(plain(target).replaceAll('\u00a0', ' '), 'Mnemonic: ' + expected);
    assert.doesNotMatch(plain(tree), /Etymology|Memory association|How to remember|Contrast/i);
    await target.props.onClick(click);
    assert.deepEqual(fixture.writes, [expected]);
    assert.ok(copyTarget(tree, 'examples'));
    assert.equal(nodes(tree).filter(node => node.type === 'MemoryGif').length, 1);
  }
});

function imageHookFixture() {
  const effects = [], refs = [], pending = [], requests = [], streams = [];
  let effectIndex, refIndex, stateIndex, currentState;
  const states = [];
  const same = (a, b) => a && b.every((item, index) => item === a[index]);
  class SSE {
    listeners = new Map(); closed = false;
    constructor(url, options) { this.url = url; this.options = options; streams.push(this); }
    addEventListener(name, callback) { this.listeners.set(name, callback); }
    stream() {}
    close() { this.closed = true; }
    emit(name, value) { this.listeners.get(name)?.({ data: JSON.stringify(value) }); }
  }
  const module = load(hookCode, {
    AbortController,
    fetch: (_url, options) => new Promise(resolve => requests.push({ options, resolve: value => resolve({ ok: true, json: async () => value }) })),
    require: name => {
      if (name === 'react') return {
        useRef: initial => refs[refIndex++] ??= { current: initial },
        useEffect: (effect, dependencies) => {
          const index = effectIndex++;
          if (!same(effects[index]?.dependencies, dependencies)) pending.push(() => {
            effects[index]?.cleanup?.(); effects[index] = { dependencies, cleanup: effect() };
          });
        },
      };
      if (name === 'react-use') return { useSetState: initial => {
        const index = stateIndex++;
        states[index] ??= { value: initial, set: update => { states[index].value = { ...states[index].value, ...update }; } };
        if (index === 0) currentState = states[index];
        return [states[index].value, states[index].set];
      } };
      if (name === 'sse.js') return { SSE };
      if (name.endsWith('/api-base-url')) return { apiBaseUrl: '/api' };
      throw new Error(name);
    },
  });
  const render = id => {
    effectIndex = refIndex = stateIndex = 0;
    const result = module.useMemoryGif(id); pending.splice(0).forEach(run => run()); return result;
  };
  return { render, requests, streams, state: () => currentState.value, cleanup: () => effects.forEach(effect => effect.cleanup?.()) };
}
const tick = () => new Promise(setImmediate);
const access = { available: true, writeToken: 'fixture' };
const complete = { phase: 'complete', message: 'Ready', frames: 2, url: `/learn/images/${'a'.repeat(64)}.gif`, previewUrl: `/learn/images/${'a'.repeat(64)}.preview.gif` };

test('stale capability responses and stale SSE animation results cannot replace the current word', async () => {
  const f = imageHookFixture();
  f.render('first'); f.render('second');
  f.requests[0].resolve(access); await tick(); assert.equal(f.streams.length, 0);
  f.requests[1].resolve(access); await tick(); assert.equal(f.streams.length, 1);
  f.render('third'); assert.equal(f.streams[0].closed, true);
  f.streams[0].emit('state', complete); assert.equal(f.state().phase, 'loading');
  f.requests[2].resolve(access); await tick();
  f.streams[1].emit('state', complete); assert.equal(f.state().phase, 'complete');
  assert.equal(f.state().url, '/api' + complete.url + '?loop=0');
  const count = f.requests.length;
  f.render('third'); assert.equal(f.requests.length, count, 'rerenders do not request new generations');
  f.cleanup();
});

test('unavailable accounts and failed streams remain quiet until an explicit retry', async () => {
  const f = imageHookFixture();
  let view = f.render('first');
  f.requests[0].resolve({ available: false, message: 'GIF access is required.' }); await tick();
  assert.equal(f.state().phase, 'error'); assert.equal(f.streams.length, 0);
  view.retry(); view = f.render('first'); assert.equal(f.requests.length, 2);
  f.requests[1].resolve(access); await tick();
  f.streams[0].emit('error'); assert.equal(f.state().phase, 'error');
  f.render('first'); assert.equal(f.requests.length, 2);
  f.cleanup();
});

test('GIF playback stays animated until reduced motion is enabled and broken images allow retry', () => {
  let state, mediaListener, effectIndex, visibilityListener;
  const effects = [], pending = [], timers = [];
  let retries = 0;
  let imageState = { ...complete, width: 1, height: 1, durationMs: 1800 };
  const media = { matches: false, addEventListener: (_name, callback) => { mediaListener = callback; }, removeEventListener: () => { mediaListener = undefined; } };
  const setState = update => { state = { ...state, ...update }; };
  const component = load(compiled('memory-gif.tsx'), {
    window: { IntersectionObserver: class { constructor(callback) { visibilityListener = callback; } observe() {} disconnect() {} },
      matchMedia: () => media, setTimeout: callback => timers.push(callback) },
    require: name => {
      if (name === 'react/jsx-runtime') return { jsx: (type, props) => ({ type, props }), jsxs: (type, props) => ({ type, props }) };
      if (name === 'react') return { useRef: () => ({ current: {} }), useEffect: (effect, dependencies) => {
        const index = effectIndex++;
        if (!effects[index] || dependencies.some((item, i) => item !== effects[index].dependencies[i])) pending.push(() => {
          effects[index]?.cleanup?.(); effects[index] = { dependencies, cleanup: effect() };
        });
      } };
      if (name === 'react-use') return { useSetState: initial => [state ??= initial, setState] };
      if (name === 'motion/react') return { useReducedMotion: () => false };
      if (name === 'antd') return { Button: 'Button' };
      if (name === 'lucide-react') return { RefreshCw: 'RefreshCw' };
      if (name === './use-memory-gif') return { useMemoryGif: () => ({ ...imageState, retry() { retries++; } }) };
      throw new Error(name);
    },
  });
  const render = () => { effectIndex = 0; const tree = component.MemoryGif({ entryId: 'fixture', word: 'reinforce' }); while (pending.length) pending.shift()(); return tree; };
  let tree = render();
  const image = () => nodes(tree).find(node => node.type === 'img');
  assert.equal(image().props.src, complete.previewUrl, 'offscreen media starts with its static preview');
  visibilityListener([{ isIntersecting: true }]); tree = render();
  assert.equal(image().props.src, complete.url);
  assert.equal(image().props.width, 1); assert.equal(image().props.height, 1);
  assert.equal(nodes(tree).filter(node => node.type === 'Button' || node.type === 'figcaption').length, 0);
  for (const durationMs of [1800, undefined]) {
    imageState = { ...imageState, durationMs, url: complete.url + '-' + durationMs };
    tree = render();
    image().props.onLoad?.(); tree = render();
    timers.splice(0).forEach(run => run()); tree = render();
    assert.equal(image().props.src, imageState.url, 'keep the same animation after all playback timers');
  }
  media.matches = true; mediaListener(); tree = render();
  assert.equal(image().props.src, complete.previewUrl);
  assert.match(image().props.alt, /First frame/);
  assert.equal(nodes(tree).filter(node => node.type === 'Button').length, 0);
  media.matches = false; mediaListener(); tree = render();
  assert.equal(image().props.src, imageState.url);
  image().props.onError(); tree = render();
  assert.equal(image(), undefined);
  assert.match(plain(tree), /could not be loaded/);
  assert.equal(retries, 0);
  nodes(tree).find(node => node.type === 'Button').props.onClick();
  assert.equal(retries, 1);
  tree = render();
  assert.equal(image().props.src, imageState.url);
  effects.forEach(effect => effect.cleanup?.()); assert.equal(mediaListener, undefined);
});

test('grammar labels expand accessibly and copy separately from pronunciation and speech', async () => {
  for (const [kind, partsOfSpeech, expected] of [
    ['word', ['transitive', 'vi'], [['vt.', 'transitive verb'], ['vi.', 'intransitive verb']]],
    ['word', ['noun'], [['n.', 'noun']]],
    ['word', ['adj.'], [['adj.', 'adjective']]],
    ['word', ['adverb'], [['adv.', 'adverb']]],
    ['word', ['prefix'], [['pref.', 'prefix']]],
    ['phrase', ['verb phrase'], [['v. phr.', 'verb phrase']]],
    ['word', undefined, []], ['sentence', ['noun'], []], ['word', [{}], []],
  ]) {
    const fixture = resultFixture({ ...word('open'), kind, partsOfSpeech });
    const tree = fixture.render();
    const labels = nodes(tree).filter(node => node.props?.['aria-description'] === 'Copy part of speech');
    assert.deepEqual(labels.map(node => [plain(node), node.props['aria-label']]), expected);
    for (const label of labels) {
      const highlighted = nodes(label).filter(node => node.props?.['data-copy-value']);
      assert.deepEqual(highlighted.map(plain), [plain(label)]);
      await label.props.onClick(click);
      assert.equal(fixture.copied(), plain(label));
    }
    if (kind === 'word') {
      await copyTarget(tree, 'IPA').props.onClick(click);
      assert.equal(fixture.copied(), word().ipa);
      nodes(tree).find(node => node.type === 'SpeechPlaybackButton').props.onClick();
      assert.equal(fixture.spoken(), 'open');
    }
  }
});

test('sentences skip the pronunciation row and audio preload while vocabulary keeps both', () => {
  for (const [lesson, expected] of [
    [{ ...sentence(), ipa: '/stale/' }, undefined],
    [word(), 'reinforce'],
    [{ ...word(), kind: 'phrase', headword: 'take care of', ipa: null }, 'take care of'],
  ]) {
    let prepared;
    const fixture = resultFixture(lesson, { onPreload: value => { prepared = value; } });
    const tree = fixture.render();
    assert.equal(prepared, expected);
    const speaker = nodes(tree).find(node => node.type === 'SpeechPlaybackButton');
    assert.equal(Boolean(speaker), Boolean(expected));
    if (speaker) speaker.props.onClick();
    else assert.equal(copyTarget(tree, 'IPA'), undefined);
    assert.equal(fixture.spoken(), expected);
    assert.ok(copyTarget(tree, 'suggestion'));
  }
});

test('verb forms share the pronunciation row after IPA, copy separately, and preserve old lessons', async () => {
  const forms = { pastTense: ['hid'], pastParticiple: ['hidden'] };
  for (const part of ['v.', 'vt.', 'vi.']) {
    const fixture = resultFixture({ ...word('hide'), partsOfSpeech: [part], ipa: '/haɪd/', verbForms: forms });
    const tree = fixture.render();
    const text = plain(tree);
    assert(text.indexOf('/haɪd/') < text.indexOf('Past: hid'));
    assert(text.indexOf('Past participle: hidden') < text.indexOf('Original:'));
    const metadata = nodes(tree).find(node => node.type === 'div' &&
      node.props?.className === 'flex flex-wrap items-center gap-2.5');
    assert.match(plain(metadata), /\/haɪd\/Past: hid · Past participle: hidden/);
    assert.equal(copyTarget(metadata, 'past tense'), copyTarget(tree, 'past tense'));
    assert.equal(copyTarget(metadata, 'past participle'), copyTarget(tree, 'past participle'));
    for (const [label, value] of [['past tense', 'hid'], ['past participle', 'hidden']]) {
      const target = copyTarget(tree, label);
      assert.equal(target.props.tabIndex, 0);
      await target.props.onClick(click);
      assert.equal(fixture.copied(), value);
    }
    nodes(tree).find(node => node.type === 'SpeechPlaybackButton').props.onClick();
    assert.equal(fixture.spoken(), 'hide');
    await copyTarget(tree, 'IPA').props.onClick(click);
    assert.equal(fixture.copied(), '/haɪd/');
  }
  const variants = resultFixture({ ...word('learn'), partsOfSpeech: ['verb'],
    verbForms: { pastTense: ['learned', 'learnt'], pastParticiple: ['learned', 'learnt'] } });
  assert.match(plain(variants.render()), /Past: learned \/ learnt · Past participle: learned \/ learnt/);
  const modal = resultFixture({ ...word('can'), partsOfSpeech: ['modal'],
    verbForms: { pastTense: ['could'], pastParticiple: [] } });
  assert.match(plain(modal.render()), /Past: could/);
  const modalMetadata = nodes(modal.render()).find(node => node.type === 'div' &&
    node.props?.className === 'flex flex-wrap items-center gap-2.5');
  assert.doesNotMatch(plain(modalMetadata), / · |Past participle:/);
  for (const lesson of [word(), { ...word('hide'), partsOfSpeech: ['v.'] },
    { ...word('open'), partsOfSpeech: ['adj.'], verbForms: forms },
    { ...sentence(), verbForms: forms }]) {
    const tree = resultFixture(lesson).render();
    assert.equal(copyTarget(tree, 'past tense'), undefined);
    assert.equal(copyTarget(tree, 'past participle'), undefined);
  }
});
