const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { test } = require('node:test');
const vm = require('node:vm');
const { transformSync } = require('esbuild');

require.extensions['.ts'] = (module, filename) => module._compile(transformSync(readFileSync(filename, 'utf8'), {
  loader: 'ts', format: 'cjs', target: 'node22',
}).code, filename);

const routes = require('../apps/service/src/app/routes/shortcuts.ts').default;
const withEnvironment = async (values, run) => {
  const previous = Object.fromEntries(Object.keys(values).map(key => [key, process.env[key]]));
  const apply = entries => {
    for (const [key, value] of Object.entries(entries)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  };
  apply(values);
  try { await run(); } finally { apply(previous); }
};
const makeApp = async () => {
  const app = require('fastify')();
  await app.register(routes, { prefix: '/api' });
  return app;
};

test('shortcut configuration returns only the configured speaker chord without exposing credentials or other settings', async () => {
  await withEnvironment({
    SELECTION_ASSISTANT_SHORTCUT: ' Control+Alt+KeyJ ',
    SELECTION_SPEAKER_SHORTCUT: ' Win+Shift+Digit9 ',
    SELECTION_ASSISTANT_API_KEY: 'private-assistant-key',
    SELECTION_SPEAKER_API_KEY: 'private-speaker-key',
    SELECTION_ASSISTANT_BASE_URL: 'https://private-assistant.test/v1',
    SELECTION_SPEAKER_BASE_URL: 'https://private-speaker.test/v1',
    SELECTION_ASSISTANT_MODEL: 'private-assistant-model',
    SELECTION_SPEAKER_MODEL: 'private-speaker-model',
  }, async () => {
    const app = await makeApp();
    try {
      const response = await app.inject({ method: 'GET', url: '/api/shortcuts' });
      assert.equal(response.statusCode, 200);
      assert.deepEqual(response.json(), {
        selectionSpeakerShortcut: 'Win+Shift+Digit9',
      });
      assert.doesNotMatch(response.payload, /private-|apiKey|baseUrl|model/);
      assert.equal((await app.inject({ method: 'POST', url: '/api/shortcuts' })).statusCode, 404);
    } finally { await app.close(); }
  });
});

test('shortcut configuration uses the default speaker chord', async () => {
  await withEnvironment({ SELECTION_ASSISTANT_SHORTCUT: undefined, SELECTION_SPEAKER_SHORTCUT: '  ' }, async () => {
    const app = await makeApp();
    try {
      const response = await app.inject({ method: 'GET', url: '/api/shortcuts' });
      assert.deepEqual(response.json(), { selectionSpeakerShortcut: 'Ctrl+Shift+0' });
    } finally { await app.close(); }
  });
});

const hookPath = require.resolve('../apps/web/src/app/features/shortcuts/use-shortcut-configuration.ts');
const hookCode = transformSync(readFileSync(hookPath, 'utf8'), { loader: 'ts', format: 'cjs', target: 'node22' }).code;
const tick = () => new Promise(resolve => setImmediate(resolve));
const fixture = () => {
  let state, dependencies, cleanup;
  const requests = [];
  const setState = patch => { state = { ...state, ...patch }; };
  const module = { exports: {} };
  vm.runInNewContext(hookCode, {
    module, exports: module.exports, AbortController,
    fetch: (url, options) => new Promise((resolve, reject) => requests.push({ url, options, resolve, reject })),
    require: name => {
      if (name === '../../api-base-url') return { apiBaseUrl: '/custom-api' };
      if (name === 'react-use') return { useSetState: initial => { state ??= initial; return [state, setState]; } };
      if (name === 'react') return {
        useEffect: (effect, nextDependencies) => {
          if (!dependencies || nextDependencies.some((value, index) => value !== dependencies[index])) {
            cleanup?.();
            dependencies = nextDependencies;
            cleanup = effect();
          }
        },
      };
      throw new Error(`Unexpected hook dependency: ${name}`);
    },
  }, { filename: hookPath });
  return {
    requests,
    render: enabled => module.exports.useShortcutConfiguration(enabled),
    state: () => ({ ...state }),
    cleanup: () => cleanup?.(),
  };
};
const respond = (request, configuration) => request.resolve({ ok: true, json: async () => configuration });
const initialState = { selectionSpeakerShortcut: null, isLoading: false, error: null };

test('the dialog fetches once per opening and shows the configured speaker chord', async () => {
  const f = fixture();
  f.render(false);
  assert.equal(f.requests.length, 0);
  assert.deepEqual(f.state(), initialState);
  f.render(true);
  f.render(true);
  assert.equal(f.requests.length, 1);
  assert.equal(f.requests[0].url, '/custom-api/shortcuts');
  assert.equal(f.state().isLoading, true);
  respond(f.requests[0], { selectionSpeakerShortcut: 'Ctrl+Alt+F9' });
  await tick();
  assert.deepEqual(f.state(), { ...initialState, selectionSpeakerShortcut: 'Ctrl+Alt+F9' });
  f.render(false);
  assert.deepEqual(f.state(), initialState);
  f.render(true);
  assert.equal(f.requests.length, 2);
  f.cleanup();
});

test('closing and reopening cancels the previous request and ignores late results', async () => {
  const f = fixture();
  f.render(true);
  const old = f.requests[0];
  f.render(false);
  assert.equal(old.options.signal.aborted, true);
  f.render(true);
  respond(old, { selectionSpeakerShortcut: 'stale' });
  await tick();
  assert.deepEqual(f.state(), { ...initialState, isLoading: true });
  respond(f.requests[1], { selectionSpeakerShortcut: 'Ctrl+F8' });
  await tick();
  assert.equal(f.state().selectionSpeakerShortcut, 'Ctrl+F8');
  f.cleanup();
  assert.equal(f.requests[1].options.signal.aborted, true);
});

test('network errors, HTTP errors, and malformed responses show a safe error without guessed shortcuts', async () => {
  for (const failure of ['network', 'http', 'invalid']) {
    const f = fixture();
    f.render(true);
    if (failure === 'network') f.requests[0].reject(new Error('private server details'));
    if (failure === 'http') f.requests[0].resolve({ ok: false, json: async () => ({ message: 'private server details' }) });
    if (failure === 'invalid') respond(f.requests[0], { selectionSpeakerShortcut: 42 });
    await tick();
    assert.equal(f.state().selectionSpeakerShortcut, null);
    assert.equal(f.state().isLoading, false);
    assert.match(f.state().error, /Could not load configured shortcuts/);
    assert.doesNotMatch(f.state().error, /private/);
    f.cleanup();
  }
});

test('aborted failures do not show an error after the dialog closes', async () => {
  const f = fixture();
  f.render(true);
  f.render(false);
  f.requests[0].reject(new Error('Aborted'));
  await tick();
  assert.deepEqual(f.state(), initialState);
});
