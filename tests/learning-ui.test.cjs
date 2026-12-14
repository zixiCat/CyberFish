const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { test } = require('node:test');
const vm = require('node:vm');
const { transformSync } = require('esbuild');
const { word } = require('./fixtures/learning.cjs');
const compiled = name => transformSync(readFileSync(require.resolve('../apps/web/src/app/features/learn/' + name), 'utf8'), { loader: name.endsWith('tsx') ? 'tsx' : 'ts', jsx: 'automatic', format: 'cjs' }).code;
const resultCode = compiled('learn-result.tsx');
const hookCode = compiled('use-memory-gif.ts');
const nodes = tree => !tree || typeof tree !== 'object' ? [] : [tree, ...[tree.props?.children].flat(Infinity).flatMap(nodes)];
const load = (code, context) => { const module = { exports: {} }; vm.runInNewContext(code, { module, exports: module.exports, ...context }); return module.exports; };

function resultFixture(result = word()) {
  let state = { revealed: false }, copied;
  const component = load(resultCode, {
    navigator: { clipboard: { writeText: async text => { copied = text; } } },
    require: name => {
      if (name === 'react/jsx-runtime') return { jsx: (type, props, key) => ({ type, props, key }), jsxs: (type, props, key) => ({ type, props, key }) };
      if (name === 'react') return { useId: () => 'chinese-fixture' };
      if (name === 'react-use') return { useSetState: () => [state, update => { state = { ...state, ...update }; }] };
      if (name === 'antd') return { Button: 'Button', message: { useMessage: () => [{ success() {}, error() {} }, null] } };
      if (name === 'lucide-react') return { Copy: 'Copy' };
      if (name.endsWith('/use-speech-playback')) return { useSpeechPlayback: () => ({ speak() {}, activeText: null, loading: false }) };
      if (name.endsWith('/speech-playback-button')) return { SpeechPlaybackButton: 'SpeechPlaybackButton' };
      if (name === './memory-gif') return { MemoryGif: 'MemoryGif' };
      throw new Error('Unexpected import: ' + name);
    },
  });
  const render = () => component.LearnResult({ result, entryId: 'entry-one', input: 'reinforce' });
  return { render, copied: () => copied };
}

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
  const copy = nodes(f.render()).find(node => node.props?.['aria-label'] === 'Copy IPA');
  await copy.props.onClick(); assert.equal(f.copied(), word().ipa);
  assert.ok(JSON.stringify(f.render()).includes('No correction needed.'));
});

test('word chunks render bold with separate short glosses and plus signs; examples are a semantic list', async () => {
  for (const headword of ['reinforce', 'monopoly']) {
    const result = { ...word(headword), examples: ['First practical example.', 'A longer second example that should wrap on a narrow window.'] };
    const fixture = resultFixture(result), tree = fixture.render();
    const parts = nodes(tree).find(node => node.props?.['aria-label'] === 'Word parts');
    assert.deepEqual(nodes(parts).filter(node => node.type === 'strong').map(node => node.props.children), result.wordParts.parts.map(part => part.chunk));
    assert.equal(nodes(parts).filter(node => node.type === 'span' && node.props.children === '+').length, 1);
    for (const part of result.wordParts.parts) assert.ok(JSON.stringify(parts).includes(part.meaning));
    assert.ok(!JSON.stringify(tree).includes('Memory association'));
    assert.ok(!JSON.stringify(tree).includes(result.mnemonic));
    assert.ok(!JSON.stringify(tree).includes('not a claim about word origins'));
    assert.equal(nodes(tree).find(node => node.type === 'MemoryGif').props.word, headword);
    const examples = nodes(tree).find(node => node.props?.['aria-label'] === 'Everyday examples');
    assert.equal(nodes(examples).find(node => node.type === 'h3').props.children, 'Everyday examples');
    assert.deepEqual(nodes(examples).filter(node => node.type === 'li').map(node => node.props.children), result.examples);
    assert.equal(nodes(examples).filter(node => node.type === 'ul').length, 1);
    await nodes(tree).find(node => node.props?.['aria-label'] === 'Copy everyday examples').props.onClick();
    assert.equal(fixture.copied(), result.examples.join('\n'));
    await nodes(tree).find(node => node.props?.['aria-label'] === 'Copy word parts').props.onClick();
    assert.equal(fixture.copied(), result.wordParts.parts.map(part => `${part.chunk} (${part.meaning})`).join(' + '));
  }
});

test('legacy prose and absent parts never become guessed chunks or a memory-association section', () => {
  const wordParts = load(compiled('word-parts.ts'), { require });
  const parser = load(compiled('learning-result.ts'), { require: name => {
    if (name === './word-parts') return wordParts;
    throw new Error('Unexpected import: ' + name);
  } });
  for (const content of [undefined, null, 'From Greek monos and polein.']) {
    const result = parser.readLearningResult(JSON.stringify({ ...word('monopoly'), wordParts: content }));
    assert.ok(result);
    const tree = resultFixture(result).render();
    assert.equal(nodes(tree).filter(node => node.type === 'strong').length, 0);
    assert.ok(JSON.stringify(tree).includes('No reliable breakdown available.'));
    assert.ok(!JSON.stringify(tree).includes('From Greek monos'));
    assert.ok(!JSON.stringify(tree).includes('Memory association'));
    assert.equal(nodes(tree).find(node => node.type === 'MemoryGif').props.word, 'monopoly');
  }
  const memoryAid = { ...word(), wordParts: { ...word().wordParts, kind: 'mnemonic' } };
  assert.ok(JSON.stringify(resultFixture(memoryAid).render()).includes(' (memory aid)'));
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

test('manual pause and live reduced-motion changes show the first generated frame with an explicit label', () => {
  let state, cleanup, mediaListener;
  const media = { matches: false, addEventListener: (_name, callback) => { mediaListener = callback; }, removeEventListener: () => { mediaListener = undefined; } };
  const setState = update => { state = { ...state, ...update }; };
  const component = load(compiled('memory-gif.tsx'), {
    window: { matchMedia: () => media },
    require: name => {
      if (name === 'react/jsx-runtime') return { jsx: (type, props) => ({ type, props }), jsxs: (type, props) => ({ type, props }) };
      if (name === 'react') return { useEffect: effect => { if (!cleanup) cleanup = effect(); } };
      if (name === 'react-use') return { useSetState: initial => [state ??= initial, setState] };
      if (name === 'motion/react') return { useReducedMotion: () => false };
      if (name === 'antd') return { Button: 'Button' };
      if (name === 'lucide-react') return { Pause: 'Pause', Play: 'Play', RefreshCw: 'RefreshCw' };
      if (name === './use-memory-gif') return { useMemoryGif: () => ({ ...complete, retry() {} }) };
      throw new Error(name);
    },
  });
  const render = () => component.MemoryGif({ entryId: 'fixture', word: 'reinforce' });
  let tree = render();
  const image = () => nodes(tree).find(node => node.type === 'img');
  const button = () => nodes(tree).find(node => node.type === 'Button');
  assert.equal(image().props.src, complete.url);
  button().props.onClick(); tree = render();
  assert.equal(image().props.src, complete.previewUrl);
  assert.ok(JSON.stringify(tree).includes('Paused · first frame of generated GIF'));
  button().props.onClick(); tree = render();
  assert.equal(image().props.src, complete.url);
  media.matches = true; mediaListener(); tree = render();
  assert.equal(image().props.src, complete.previewUrl);
  assert.equal(button().props.disabled, true);
  media.matches = false; mediaListener(); tree = render();
  assert.equal(image().props.src, complete.url);
  cleanup(); assert.equal(mediaListener, undefined);
});
