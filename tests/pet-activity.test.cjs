const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { test } = require('node:test');
const vm = require('node:vm');
const { transformSync } = require('esbuild');

const sourcePath = require.resolve('../apps/web/src/app/features/pet/pet-activity.ts');
const compiled = transformSync(readFileSync(sourcePath, 'utf8'), {
  loader: 'ts', format: 'cjs', target: 'node22',
}).code;

const fixture = () => {
  const module = { exports: {} };
  // No browser globals are supplied: server rendering must be able to import the store.
  vm.runInNewContext(compiled, { module, exports: module.exports, require }, { filename: sourcePath });
  const { petEvents, usePetActivityStore } = module.exports;
  return { events: petEvents, state: () => usePetActivityStore.getState() };
};

test('the activity store imports without a browser and keeps concurrent sources independent', () => {
  const f = fixture();
  assert.equal(f.state().reaction, null);
  const command = f.events.start('command', 'working');
  const assistant = f.events.start('assistant', 'thinking');
  const translation = f.events.start('translation', 'reading');
  const speech = f.events.start('speech', 'speaking');
  assert.ok(command < assistant && assistant < translation && translation < speech);
  for (const [source, id, mood] of [
    ['command', command, 'working'], ['assistant', assistant, 'thinking'],
    ['translation', translation, 'reading'], ['speech', speech, 'speaking'],
  ]) {
    assert.equal(f.state().activities[source].id, id);
    assert.equal(f.state().activities[source].mood, mood);
  }
  f.events.finish('translation', translation, 'success');
  assert.equal(f.state().activities.translation, undefined);
  assert.equal(f.state().activities.command.id, command);
  assert.equal(f.state().activities.assistant.id, assistant);
  assert.equal(f.state().activities.speech.id, speech);
  assert.equal(f.state().reaction.mood, 'happy');
});

test('a replaced operation ignores stale success, failure, and cancellation events', () => {
  const f = fixture();
  const old = f.events.start('translation', 'reading');
  const current = f.events.start('translation', 'thinking');
  f.events.react('curious');
  const reaction = f.state().reaction;
  for (const result of ['success', 'error', 'cancelled']) {
    f.events.finish('translation', old, result);
    assert.equal(f.state().activities.translation.id, current);
    assert.equal(f.state().activities.translation.mood, 'thinking');
    assert.equal(f.state().reaction, reaction);
  }
  f.events.finish('translation', current, 'success');
  assert.equal(f.state().activities.translation, undefined);
  assert.equal(f.state().reaction.mood, 'happy');
});

test('completion must match both its source and operation id', () => {
  const f = fixture();
  const command = f.events.start('command', 'working');
  const speech = f.events.start('speech', 'speaking');
  f.events.finish('command', speech, 'error');
  assert.equal(f.state().activities.command.id, command);
  assert.equal(f.state().activities.speech.id, speech);
  assert.equal(f.state().reaction, null);
  f.events.finish('assistant', command, 'success');
  assert.equal(f.state().reaction, null);
});

test('success and failure react once even if terminal events arrive repeatedly', () => {
  for (const [result, mood] of [['success', 'happy'], ['error', 'sad']]) {
    const f = fixture();
    const id = f.events.start('assistant', 'thinking');
    f.events.finish('assistant', id, result);
    const reaction = f.state().reaction;
    assert.equal(reaction.mood, mood);
    assert.equal(f.state().activities.assistant, undefined);
    for (const duplicate of ['success', 'error', 'cancelled']) {
      f.events.finish('assistant', id, duplicate);
      assert.equal(f.state().reaction, reaction);
    }
    f.events.clearReaction(reaction.id);
    f.events.finish('assistant', id, result);
    assert.equal(f.state().reaction, null, 'late stream deltas cannot replay a consumed reaction');
  }
});

test('cancellation clears only its active operation without creating a sad reaction', () => {
  const f = fixture();
  const speech = f.events.start('speech', 'speaking');
  f.events.finish('speech', speech, 'cancelled');
  assert.equal(f.state().activities.speech, undefined);
  assert.equal(f.state().reaction, null);

  const translation = f.events.start('translation', 'reading');
  const command = f.events.start('command', 'working');
  f.events.react('happy');
  const previousReaction = f.state().reaction;
  f.events.finish('translation', translation, 'cancelled');
  assert.equal(f.state().reaction, previousReaction);
  assert.equal(f.state().activities.command.id, command);
});

test('reaction clearing is guarded so a finished clip cannot clear a newer reaction', () => {
  const f = fixture();
  f.events.react('curious');
  const old = f.state().reaction;
  f.events.react('sad');
  const current = f.state().reaction;
  assert.ok(current.id > old.id);
  f.events.clearReaction(old.id);
  assert.equal(f.state().reaction, current);
  f.events.clearReaction(current.id);
  assert.equal(f.state().reaction, null);
  f.events.clearReaction(current.id);
  assert.equal(f.state().reaction, null);
});

test('activity and reaction identities stay unique after operations are removed', () => {
  const f = fixture();
  const ids = [];
  for (let index = 0; index < 20; index++) {
    const operation = f.events.start('command', 'working');
    ids.push(operation);
    f.events.finish('command', operation, index % 2 ? 'success' : 'error');
    ids.push(f.state().reaction.id);
    f.events.clearReaction(f.state().reaction.id);
    f.events.react('curious');
    ids.push(f.state().reaction.id);
  }
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ids.every((id, index) => index === 0 || id > ids[index - 1]));
});

const tick = () => new Promise(resolve => setImmediate(resolve));
const deferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
};

const hookFixture = (filename) => {
  const pet = fixture();
  const sources = [];
  const cleanups = [];
  const players = [];
  const lookups = [];
  const timers = new Map();
  let timerId = 0;
  const browserWindow = {
    setTimeout: callback => { timers.set(++timerId, callback); return timerId; },
    clearTimeout: id => timers.delete(id),
  };
  class SSE {
    static CLOSED = 2;
    constructor(url, options) { this.options = options; this.url = url; this.listeners = new Map(); this.readyState = 0; sources.push(this); }
    addEventListener(type, listener) {
      if (!this.listeners.has(type)) this.listeners.set(type, []);
      this.listeners.get(type).push(listener);
    }
    emit(type, payload) {
      for (const listener of this.listeners.get(type) ?? []) listener({ data: JSON.stringify(payload) });
    }
    stream() { this.readyState = 1; }
    close() {
      if (this.readyState === SSE.CLOSED) return;
      this.readyState = SSE.CLOSED;
      this.emit('readystatechange');
    }
  }
  const createPcmPlayer = () => {
    const finished = deferred();
    const player = {
      finished, finishCalls: 0, stopCalls: 0, chunks: [],
      resume: async () => undefined,
      append: (data) => player.chunks.push(data),
      finish: () => { player.finishCalls++; return finished.promise; },
      stop: () => { player.stopCalls++; finished.resolve(); },
    };
    players.push(player);
    return player;
  };
  const sourcePath = require.resolve(`../apps/web/src/app/features/${filename}`);
  const module = { exports: {} };
  const compiled = transformSync(readFileSync(sourcePath, 'utf8'), {
    loader: filename.endsWith('.tsx') ? 'tsx' : 'ts', format: 'cjs', target: 'node22', jsx: 'automatic',
  }).code;
  vm.runInNewContext(compiled, {
    module, exports: module.exports, AbortController, crypto: require("node:crypto"),
    window: browserWindow,
    require: name => {
      if (name === './speech-stream') {
        const speechModule = { exports: {} };
        const speechPath = require.resolve('../apps/web/src/app/features/speech/speech-stream.ts');
        vm.runInNewContext(transformSync(readFileSync(speechPath, 'utf8'), { loader: 'ts', format: 'cjs' }).code, {
          module: speechModule, exports: speechModule.exports, window: browserWindow,
          require: dependency => dependency === 'sse.js' ? { SSE } : { apiBaseUrl: '/api' },
        });
        return speechModule.exports;
      }
      if (name === 'react') return {
        useRef: value => ({ current: value }),
        useCallback: callback => callback,
        useMemo: callback => callback(),
        useImperativeHandle: (ref, create) => { if (ref) ref.current = create(); },
        useEffect: setup => { const cleanup = setup(); if (cleanup) cleanups.push(cleanup); },
      };
      if (name === 'react-use') return {
        useSetState: initial => {
          const state = { ...initial };
          return [state, next => Object.assign(state, typeof next === 'function' ? next(state) : next)];
        },
      };
      if (name === 'sse.js') return { SSE };
      if (name.endsWith('/api-base-url')) return { apiBaseUrl: '/api' };
      if (name.endsWith('/pet-activity')) return { petEvents: pet.events };
      if (name === './pcm-player') return { createPcmPlayer };
      if (name === 'react-hotkeys-hook') return { useHotkeys: () => () => undefined };
      if (name === 'match-sorter' || name === 'react/jsx-runtime') return require(name);
      if (name === 'antd') return { Alert: 'Alert', Button: 'Button', Spin: 'Spin' };
      if (name.endsWith('/text-composer')) return { TextComposer: 'TextComposer' };
      if (name.endsWith('/loading-indicator')) return { ResultLoading: 'ResultLoading' };
      if (name.endsWith('/animated-list')) return { AnimatedList: 'AnimatedList' };
      if (name === './translation-result') return { TranslationResult: 'TranslationResult' };
      if (name === './translation-api') return {
        readTranslationHistory: async () => [],
        searchTranslation: (query, signal) => {
          const result = deferred();
          lookups.push({ query, signal, ...result });
          return result.promise;
        },
      };
      throw new Error(`Unexpected hook dependency: ${name}`);
    },
  }, { filename: sourcePath });
  return { ...pet, hooks: module.exports, sources, players, lookups, timers, cleanup: () => cleanups.forEach(run => run()) };
};

test('assistant snapshots restore busy state without replaying historical results; deltas finish once', () => {
  const f = hookFixture('selection-assistant/use-selection-assistant-feed.ts');
  f.hooks.useSelectionAssistantFeed(() => undefined);
  const feed = f.sources[0];
  feed.emit('snapshot', { entry: { id: 'old', status: 'complete' }, shortcut: 'Alt+A' });
  assert.equal(f.state().reaction, null);
  feed.emit('entry', { entry: { id: 'old', status: 'complete' } });
  assert.equal(f.state().reaction, null);
  feed.emit('snapshot', { entry: { id: 'active', status: 'streaming' }, shortcut: 'Alt+A' });
  const active = f.state().activities.assistant.id;
  for (let index = 0; index < 4; index++) feed.emit('entry', { entry: { id: 'active', status: 'streaming', outputText: `${index}` } });
  assert.equal(f.state().activities.assistant.id, active);
  feed.emit('entry', { entry: { id: 'active', status: 'complete' } });
  assert.equal(f.state().activities.assistant, undefined);
  assert.equal(f.state().reaction.mood, 'happy');
  f.events.clearReaction(f.state().reaction.id);
  feed.emit('entry', { entry: { id: 'active', status: 'complete' } });
  feed.emit('entry', { entry: { id: 'active', status: 'streaming' } });
  assert.equal(f.state().activities.assistant, undefined);
  assert.equal(f.state().reaction, null);
});

test('assistant replacement, errors and cleanup cannot leave busy state or replay stale completion', () => {
  const f = hookFixture('selection-assistant/use-selection-assistant-feed.ts');
  f.hooks.useSelectionAssistantFeed(() => undefined);
  const feed = f.sources[0];
  feed.emit('entry', { entry: { id: 'first', status: 'loading' } });
  feed.emit('entry', { entry: { id: 'current', status: 'loading' } });
  const current = f.state().activities.assistant.id;
  feed.emit('entry', { entry: { id: 'first', status: 'complete' } });
  assert.equal(f.state().activities.assistant.id, current);
  assert.equal(f.state().reaction, null);
  feed.emit('error', { message: 'Fixture disconnect' });
  assert.equal(f.state().activities.assistant, undefined);
  assert.equal(f.state().reaction.mood, 'sad');
  f.events.clearReaction(f.state().reaction.id);
  feed.emit('snapshot', { entry: { id: 'current', status: 'streaming' } });
  assert.ok(f.state().activities.assistant);
  f.cleanup();
  assert.equal(f.state().activities.assistant, undefined);
  feed.emit('entry', { entry: { id: 'current', status: 'complete' } });
  assert.equal(f.state().reaction, null);
});

test('speech reacts after PCM finishes, and duplicate stream completion cannot finish twice', async () => {
  const f = hookFixture('speech/use-speech-playback.ts');
  const errors = [];
  const hook = f.hooks.useSpeechPlayback('fixture', message => errors.push(message));
  hook.speak('Hello');
  await tick();
  const source = f.sources[0];
  source.emit('audio', { data: 'AAAA' });
  source.emit('complete');
  source.emit('complete');
  source.emit('error', { message: 'Closed stream after complete' });
  assert.equal(f.players[0].finishCalls, 1);
  assert.equal(f.state().activities.speech.mood, 'speaking');
  assert.equal(f.state().reaction, null);
  f.players[0].finished.resolve();
  await tick();
  assert.equal(f.state().activities.speech, undefined);
  assert.equal(f.state().reaction.mood, 'happy');
  assert.deepEqual(errors, []);
});

test('stopping or replacing speech cancels silently and late PCM completion cannot finish a newer run', async () => {
  const f = hookFixture('speech/use-speech-playback.ts');
  const errors = [];
  const hook = f.hooks.useSpeechPlayback('fixture', message => errors.push(message));
  hook.speak('First');
  await tick();
  f.sources[0].emit('audio', { data: 'AAAA' });
  f.sources[0].emit('complete');
  hook.speak('Second');
  const second = f.state().activities.speech.id;
  await tick();
  f.sources[0].emit('error', { message: 'Late old error' });
  assert.equal(f.state().activities.speech.id, second);
  assert.equal(f.state().reaction, null);
  hook.speak('Second');
  await tick();
  assert.equal(f.state().activities.speech, undefined);
  assert.equal(f.state().reaction, null);
  assert.deepEqual(errors, []);
});

test('speech generation and PCM playback failures clear activity and react sad once', async () => {
  for (const failure of ['stream', 'empty', 'playback', 'timeout']) {
    const f = hookFixture('speech/use-speech-playback.ts');
    const errors = [];
    f.hooks.useSpeechPlayback('fixture', message => errors.push(message)).speak('Hello');
    await tick();
    const source = f.sources[0];
    if (failure === 'stream') source.emit('error', { message: 'Fixture stream failure' });
    if (failure === 'empty') source.emit('complete');
    if (failure === 'timeout') [...f.timers.values()][0]();
    if (failure === 'playback') {
      source.emit('audio', { data: 'AAAA' });
      source.emit('complete');
      f.players[0].finished.reject(new Error('Fixture decoder failure'));
      await tick();
    }
    assert.equal(f.state().activities.speech, undefined, failure);
    assert.equal(f.state().reaction.mood, 'sad', failure);
    const reaction = f.state().reaction;
    source.emit('error', { message: 'Duplicate failure' });
    assert.equal(f.state().reaction, reaction);
    assert.equal(errors.length, 1, failure);
  }
});

test('short readouts prepare silently and Play adopts buffered and future chunks from the same request', async () => {
  const f = hookFixture('speech/use-speech-playback.ts');
  const errors = [];
  const hook = f.hooks.useSpeechPlayback('estimate', message => errors.push(message), 'estimate');
  [...f.timers.values()][0]();
  assert.equal(f.sources.length, 1);
  const stream = f.sources[0];
  stream.emit('audio', { data: 'buffered-pcm' });
  assert.equal(f.players.length, 0, 'preparation cannot open an audio device or play');
  assert.equal(f.state().activities.speech, undefined, 'preparation has no speaking reaction');
  hook.speak('estimate');
  assert.equal(f.sources.length, 1, 'Play must not restart generation');
  assert.deepEqual(f.players[0].chunks, ['buffered-pcm']);
  stream.emit('audio', { data: 'live-pcm' });
  assert.deepEqual(f.players[0].chunks, ['buffered-pcm', 'live-pcm']);
  stream.emit('complete', {});
  assert.equal(f.players[0].finishCalls, 1);
  f.players[0].finished.resolve();
  await tick();
  assert.equal(f.state().reaction.mood, 'happy');
  assert.deepEqual(errors, []);
});

test('a completed prepared readout starts without reconnecting and waits for actual playback completion', async () => {
  const f = hookFixture('speech/use-speech-playback.ts');
  const hook = f.hooks.useSpeechPlayback('ready', () => undefined, 'ready');
  [...f.timers.values()][0]();
  f.sources[0].emit('audio', { data: 'ready-pcm' });
  f.sources[0].emit('complete', {});
  hook.speak('ready');
  assert.equal(f.sources.length, 1);
  assert.deepEqual(f.players[0].chunks, ['ready-pcm']);
  assert.equal(f.state().reaction, null);
  f.players[0].finished.resolve();
  await tick();
  assert.equal(f.state().reaction.mood, 'happy');
});

test('failed preparation stays quiet and retries on Play; unused preparation is cancelled on cleanup', () => {
  const f = hookFixture('speech/use-speech-playback.ts');
  const errors = [];
  const hook = f.hooks.useSpeechPlayback('word', message => errors.push(message), 'word');
  [...f.timers.values()][0]();
  f.sources[0].emit('error', { message: 'temporary preparation failure' });
  assert.deepEqual(errors, []);
  hook.speak('word');
  assert.equal(f.sources.length, 2);
  f.cleanup();
  assert.ok(f.sources.every(source => source.readyState === 2));
  assert.deepEqual(errors, []);
  const unused = hookFixture('speech/use-speech-playback.ts');
  unused.hooks.useSpeechPlayback('other', () => undefined, 'other');
  [...unused.timers.values()][0]();
  unused.cleanup();
  assert.equal(unused.sources[0].readyState, 2);
  assert.equal(unused.players.length, 0);
});

test('long readouts stay on demand and early Play cancels the pending preparation timer', () => {
  const f = hookFixture('speech/use-speech-playback.ts');
  const hook = f.hooks.useSpeechPlayback('long', () => undefined, 'x'.repeat(241));
  assert.equal(f.timers.size, 0);
  assert.equal(f.sources.length, 0);
  hook.speak('x'.repeat(241));
  assert.equal(f.sources.length, 1);
  f.cleanup();
  const early = hookFixture('speech/use-speech-playback.ts');
  const ready = early.hooks.useSpeechPlayback('ready', () => undefined, 'ready');
  const preparationTimer = [...early.timers.keys()][0];
  ready.speak('ready');
  assert.equal(early.timers.has(preparationTimer), false);
  assert.equal(early.sources.length, 1);
  early.cleanup();
});

test('unused audio preparation has a bounded memory buffer and safely retries after overflow', () => {
  const f = hookFixture('speech/use-speech-playback.ts');
  const errors = [];
  const hook = f.hooks.useSpeechPlayback('ready', message => errors.push(message), 'ready');
  [...f.timers.values()][0]();
  f.sources[0].emit('audio', { data: 'x'.repeat(1_400_001) });
  assert.equal(f.sources[0].readyState, 2);
  assert.deepEqual(errors, []);
  hook.speak('ready');
  assert.equal(f.sources.length, 2);
  f.cleanup();
});

test('commands only celebrate exit code zero with no signal and terminal events settle once', () => {
  for (const [code, signal, mood] of [[0, null, 'happy'], [1, null, 'sad'], [null, null, 'sad'], [0, 'SIGTERM', 'sad']]) {
    const f = hookFixture('commands/use-command-console.ts');
    const hook = f.hooks.useCommandConsole();
    hook.runCommand({ name: 'fixture', command: 'fixture' });
    assert.equal(f.state().activities.command.mood, 'working');
    const source = f.sources[1];
    source.emit('exit', { code, signal });
    assert.equal(f.state().activities.command, undefined);
    assert.equal(f.state().reaction.mood, mood);
    const reaction = f.state().reaction;
    source.emit('exit', { code: 0, signal: null });
    source.emit('error', { message: 'Late error' });
    assert.equal(f.state().reaction, reaction);
  }
});

test('command SSE errors react sad; unmounting an active command cancels silently', () => {
  for (const mode of ['error', 'unmount']) {
    const f = hookFixture('commands/use-command-console.ts');
    f.hooks.useCommandConsole().runCommand({ name: 'fixture', command: 'fixture' });
    const source = f.sources[1];
    if (mode === 'error') source.emit('error', { message: 'Fixture command failed' });
    else f.cleanup();
    assert.equal(f.state().activities.command, undefined);
    assert.equal(f.state().reaction?.mood ?? null, mode === 'error' ? 'sad' : null);
    const reaction = f.state().reaction;
    source.emit('exit', { code: 0, signal: null });
    assert.equal(f.state().reaction, reaction);
  }
});

test('translation replacement cancels the previous token and ignores late lookup results', async () => {
  const f = hookFixture('translation/translation-panel.tsx');
  const ref = { current: null };
  f.hooks.TranslationPanel({ ref });
  ref.current.searchText('old');
  ref.current.searchText('current');
  const current = f.state().activities.translation.id;
  assert.equal(f.lookups[0].signal.aborted, true);
  f.lookups[0].resolve({ entry: { query: 'old' }, history: [] });
  await tick();
  assert.equal(f.state().activities.translation.id, current);
  assert.equal(f.state().reaction, null);
  f.lookups[1].resolve({ entry: { query: 'current' }, history: [] });
  await tick();
  assert.equal(f.state().activities.translation, undefined);
  assert.equal(f.state().reaction.mood, 'happy');
});

test('translation errors react sad while draft edits and unmount cancel without replay', async () => {
  const f = hookFixture('translation/translation-panel.tsx');
  const ref = { current: null };
  const panel = f.hooks.TranslationPanel({ ref });
  ref.current.searchText('failure');
  f.lookups[0].reject(new Error('Fixture lookup failed'));
  await tick();
  assert.equal(f.state().activities.translation, undefined);
  assert.equal(f.state().reaction.mood, 'sad');
  f.events.clearReaction(f.state().reaction.id);
  ref.current.searchText('edit');
  const composer = panel.props.children.props.children[0];
  composer.props.onValueChange('changed draft');
  assert.equal(f.lookups[1].signal.aborted, true);
  f.lookups[1].reject(new Error('Late aborted failure'));
  await tick();
  assert.equal(f.state().activities.translation, undefined);
  assert.equal(f.state().reaction, null);
  ref.current.searchText('unmount');
  f.cleanup();
  f.lookups[2].resolve({ entry: { query: 'unmount' }, history: [] });
  await tick();
  assert.equal(f.state().activities.translation, undefined);
  assert.equal(f.state().reaction, null);
});

test('Stop closes only the active submission, clears thinking and ignores stale feed events', () => {
  const f = hookFixture('selection-assistant/use-selection-assistant-feed.ts');
  const panel = f.hooks.useSelectionAssistantFeed(() => undefined);
  const feed = f.sources[0];
  assert(panel.submitText('wrong'));
  const first = f.sources[1];
  const { id } = JSON.parse(first.options.payload);
  assert.ok(id);
  feed.emit('entry', { entry: { id, status: 'streaming' } });
  assert.ok(f.state().activities.assistant);
  panel.stop();
  assert.equal(first.readyState, 2);
  assert.equal(feed.readyState, 1);
  assert.equal(f.state().activities.assistant, undefined);
  assert(panel.submitText('right'));
  first.emit('error', { message: 'late' });
  feed.emit('entry', { entry: { id, status: 'complete' } });
  assert.equal(f.state().reaction, null);
  assert.equal(f.sources[2].readyState, 1);
  panel.stop();
  feed.emit('entry', { entry: { id: JSON.parse(f.sources[2].options.payload).id, status: 'loading' } });
  assert.equal(f.state().activities.assistant, undefined);
  f.cleanup();
});
