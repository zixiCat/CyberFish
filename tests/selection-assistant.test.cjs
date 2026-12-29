const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { mkdtemp, readFile, rm, writeFile } = require('node:fs/promises');
const { createServer } = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { after, before, test } = require('node:test');
const { transformSync } = require('esbuild');

require.extensions['.ts'] = (module, filename) => module._compile(transformSync(readFileSync(filename, 'utf8'), {
  loader: 'ts', format: 'cjs', target: 'node22',
}).code, filename);

const { createSelectionAssistantController } = require('../apps/service/src/app/automation/selection-assistant/store.ts');
const { createSelectionAssistantRunner } = require('../apps/service/src/app/automation/selection-assistant/runner.ts');
const { buildSelectionAssistantPrompts } = require('../apps/service/src/app/automation/selection-assistant/prompt.ts');
const { generateSelectionAssistantResponse } = require('../apps/service/src/app/automation/selection-assistant/llm.ts');
const { appendSelectionAssistantOutput } = require('../apps/service/src/app/automation/selection-assistant/log.ts');
const { readSelectionAssistantConfig } = require('../apps/service/src/app/automation/selection-assistant/config.ts');
const routes = require('../apps/service/src/app/routes/selection-assistant.ts').default;
let temporaryRoot;
let provider;
let config;
const requests = [];
let providerMode = 'success';
let learningReply;
let releaseProvider;

test('assistant and translation share OpenAI defaults while retaining explicit feature overrides', () => {
  const defaults = readSelectionAssistantConfig({});
  assert.equal(defaults.apiKey, '');
  assert.equal(defaults.baseUrl, 'https://api.openai.com/v1');
  assert.equal(defaults.model, 'gpt-6.1-terra');
  const shared = readSelectionAssistantConfig({ OPENAI_API_KEY: ' shared-fixture ', OPENAI_BASE_URL: ' https://example.test/v1/// ' });
  assert.equal(shared.apiKey, 'shared-fixture');
  assert.equal(shared.baseUrl, 'https://example.test/v1');
  const overridden = readSelectionAssistantConfig({
    OPENAI_API_KEY: 'shared-fixture', OPENAI_BASE_URL: 'https://example.test/v1',
    SELECTION_ASSISTANT_API_KEY: ' feature-fixture ', SELECTION_ASSISTANT_BASE_URL: ' http://127.0.0.1/v1/ ',
    SELECTION_ASSISTANT_MODEL: ' fixture-model ',
  });
  assert.equal(overridden.apiKey, 'feature-fixture');
  assert.equal(overridden.baseUrl, 'http://127.0.0.1/v1');
  assert.equal(overridden.model, 'fixture-model');
});

test('the production build includes the default assistant prompt at its runtime path', () => {
  const { assetGlobsToFiles } = require('@nx/js/src/utils/assets/assets');
  const root = path.resolve(__dirname, '..');
  const assets = require('../apps/service/package.json').nx.targets.build.options.assets;
  const output = path.join(root, 'apps/service/dist');
  const files = assetGlobsToFiles(assets, root, output);
  const prompt = files.find((file) => path.basename(file.input) === 'selection-assistant.prompt.md');
  assert.ok(prompt, 'The built assistant needs its default prompt even without a custom prompt path.');
  assert.equal(prompt.output, path.join(output, 'apps/service/src/assets/selection-assistant.prompt.md'));
  const helper = files.find(file => path.basename(file.input) === 'word-parts.cjs');
  assert.equal(helper?.output, path.join(output, 'shared/learning/word-parts.cjs'));
  assert(files.some(file => file.output === path.join(output, 'shared/learning/lesson-preview.cjs')));
  const { userPrompt } = buildSelectionAssistantPrompts(prompt.input, 'hypothetical');
  assert.match(userPrompt, /hypothetical/);
  assert.match(userPrompt, /JSON/);
  assert.doesNotMatch(userPrompt, /Markdown only/);
});

before(async () => {
  temporaryRoot = await mkdtemp(path.join(os.tmpdir(), 'cyberfish-assistant-'));
  await writeFile(path.join(temporaryRoot, 'prompt.md'), 'Explain the supplied text.');
  provider = createServer(async (request, response) => {
    let body = '';
    for await (const chunk of request) body += chunk;
    if (request.method !== 'POST' || request.url !== '/v1/responses' || providerMode === 'http') {
      response.setHeader('x-request-id', 'req_http');
      response.writeHead(providerMode === 'http' ? 400 : 404, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ error: { message: 'Fixture provider rejected the request', type: 'invalid_request_error' } }));
      return;
    }
    requests.push(JSON.parse(body));
    response.setHeader('x-request-id', 'req_text');
    response.setHeader('Content-Type', 'text/event-stream');
    let sequence = 0;
    const emit = (type, data = {}) => response.write(`event: ${type}\ndata: ${JSON.stringify({ type, sequence_number: sequence++, ...data })}\n\n`);
    const result = { id: 'resp_fixture', object: 'response', status: 'in_progress', output: [], error: null };
    emit('response.created', { response: result });
    emit('response.reasoning_summary_text.delta', { delta: 'Ignored reasoning text' });
    if (providerMode === 'paused') {
      const text = JSON.stringify(require('./fixtures/learning.cjs').word());
      const split = text.indexOf('practical') + 4;
      const wait = new Promise(resolve => { releaseProvider = resolve; });
      emit('response.output_text.delta', { delta: text.slice(0, split) });
      await wait;
      emit('response.output_text.delta', { delta: text.slice(split) });
    } else if (providerMode !== 'empty') {
      for (const delta of providerMode === 'learning' ? [JSON.stringify(learningReply)] : ['Hello', ' from the assistant.']) {
        emit('response.output_text.delta', { delta, item_id: 'msg_fixture', output_index: 0, content_index: 0 });
      }
    }
    if (providerMode === 'failed') {
      emit('response.failed', { response: { ...result, status: 'failed', error: { code: 'server_error', message: 'Fixture response failed' } } });
    } else if (providerMode === 'incomplete') {
      emit('response.incomplete', { response: { ...result, status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' } } });
    } else if (providerMode === 'error') {
      emit('error', { message: 'Fixture stream error', code: 'server_error', param: null });
    } else if (providerMode !== 'truncated') {
      emit('response.output_text.done', { text: 'Hello from the assistant.', item_id: 'msg_fixture', output_index: 0, content_index: 0 });
      emit('response.completed', { response: { ...result, status: 'completed' } });
    }
    response.end();
  });
  await new Promise((resolve) => provider.listen(0, '127.0.0.1', resolve));
  config = {
    apiKey: 'fixture-key', baseUrl: `http://127.0.0.1:${provider.address().port}/v1`, model: 'fixture-model',
    promptFilePath: path.join(temporaryRoot, 'prompt.md'), logFilePaths: [],
  };
});

after(async () => {
  await new Promise((resolve) => provider.close(resolve));
  await rm(temporaryRoot, { recursive: true, force: true });
});

const fixture = (overrides = {}) => {
  const controller = createSelectionAssistantController();
  const entries = [];
  const logs = [];
  const errors = [];
  controller.subscribe((entry) => entries.push(entry));
  const run = createSelectionAssistantRunner({
    config, controller,
    generate: (text, onDelta, signal, ids) => generateSelectionAssistantResponse(config, buildSelectionAssistantPrompts(config.promptFilePath, text), onDelta, signal, ids),
    appendOutput: async (text) => { logs.push(text); },
    onError: (error) => errors.push(error),
    ...overrides,
  });
  return { ...controller, run, entries, logs, errors };
};

test('manual multiline text uses the existing prompts, configured model, streaming and output log', async () => {
  const file = path.join(temporaryRoot, 'manual-log.md');
  const assistant = fixture({ appendOutput: (text) => appendSelectionAssistantOutput([file], text) });
  const task = assistant.run('  first line\nsecond line  ');
  assert.equal(task.entry.status, 'loading');
  assert.equal(task.entry.inputText, 'first line\nsecond line');
  await task.completion;
  assert.deepEqual(assistant.entries.map((entry) => entry.status), ['loading', 'streaming', 'streaming', 'complete']);
  assert.equal(new Set(assistant.entries.map((entry) => entry.id)).size, 1);
  assert.equal(requests.at(-1).model, config.model);
  assert.equal(requests.at(-1).stream, true);
  assert.equal(requests.at(-1).store, true);
  assert.equal(assistant.entries.at(-1).responseId, 'resp_fixture');
  assert.equal(assistant.entries.at(-1).requestId, 'req_text');
  assert.deepEqual(requests.at(-1).reasoning, { effort: 'none' });
  assert.equal(requests.at(-1).temperature, undefined);
  assert.equal(requests.at(-1).messages, undefined);
  assert.match(requests.at(-1).instructions, /translation and sentence-optimization assistant/);
  assert.ok(requests.at(-1).input.includes('Explain the supplied text.'));
  assert.ok(requests.at(-1).input.includes('first line\nsecond line'));
  assert.deepEqual(assistant.entries.filter(entry => entry.status === 'streaming').map(entry => entry.outputText), ['Hello', 'Hello from the assistant.']);
  assert.match(await readFile(file, 'utf8'), /Hello from the assistant\./);
});

test('Responses failures, incomplete output and interrupted streams publish errors without logging a success', async () => {
  try {
    for (const [mode, message] of [
      ['failed', /Fixture response failed/], ['incomplete', /incomplete response/],
      ['error', /Fixture stream error/], ['http', /Fixture provider rejected/],
      ['truncated', /stopped before completing/], ['empty', /no answer/],
    ]) {
      providerMode = mode;
      const assistant = fixture();
      await assistant.run('preserve my input').completion;
      assert.equal(assistant.getSnapshot().entry.status, 'error', mode);
      assert.equal(assistant.getSnapshot().entry.inputText, 'preserve my input');
      assert.match(assistant.getSnapshot().entry.errorMessage, message);
      assert.equal(assistant.getSnapshot().entry.requestId, mode === 'http' ? 'req_http' : 'req_text');
      assert.deepEqual(assistant.logs, []);
      providerMode = 'success';
      await assistant.run('retry').completion;
      assert.equal(assistant.getSnapshot().entry.status, 'complete');
    }
  } finally {
    providerMode = 'success';
  }
});

test('Learning rejects overlapping submissions and releases the lock on completion', async () => {
  const assistant = fixture();
  const first = assistant.run('first');
  assert.equal(assistant.run('overlap'), null);
  await first.completion;
  assert.equal(assistant.getSnapshot().entry.status, 'complete');
  await assistant.run('retry').completion;
  assert.deepEqual(assistant.logs, ['Hello from the assistant.', 'Hello from the assistant.']);
});

test('empty input and provider failure publish errors and allow retry, preserving supplied input', async () => {
  const assistant = fixture({
    generate: async () => { throw new Error('Provider unavailable'); },
  });
  await assistant.run(' \n ').completion;
  assert.equal(assistant.getSnapshot().entry.errorMessage, 'Enter some text to start the assistant.');
  await assistant.run('keep my text').completion;
  assert.equal(assistant.getSnapshot().entry.errorMessage, 'Provider unavailable');
  assert.equal(assistant.getSnapshot().entry.inputText, 'keep my text');
  assert.equal(assistant.getSnapshot().entry.status, 'error');
  assert.deepEqual(assistant.logs, []);
});

test('a log failure retains the successful result and releases the shared lock', async () => {
  const assistant = fixture({ appendOutput: async () => { throw new Error('Read-only output'); } });
  await assistant.run('text').completion;
  assert.equal(assistant.getSnapshot().entry.status, 'complete');
  assert.equal(assistant.errors.length, 1);
  await assistant.run('next').completion;
});

test('POST validates input, rejects overlap, streams results, and leaves the feed snapshot up to date', async () => {
  const app = require('fastify')();
  const assistant = fixture();
  app.decorate('selectionAssistant', assistant);
  await app.register(require('@fastify/sensible'));
  await app.register(routes);
  try {
    for (const payload of [{ inputText: '' }, { inputText: ' \n ' }, {}, { inputText: {} }]) {
      const result = await app.inject({ method: 'POST', url: '/selection-assistant/run', payload });
      assert.equal(result.statusCode, 400);
    }
    assert.equal(assistant.entries.length, 0);
    const selected = assistant.run('sample text');
    const busy = await app.inject({ method: 'POST', url: '/selection-assistant/run', payload: { inputText: 'overlap' } });
    assert.equal(busy.statusCode, 409);
    await selected.completion;
    const result = await app.inject({ method: 'POST', url: '/selection-assistant/run', payload: { inputText: ' typed input ' } });
    assert.equal(result.statusCode, 200);
    assert.match(result.headers['content-type'], /text\/event-stream/);
    assert.match(result.body, /event: entry/);
    assert.match(result.body, /"status":"loading"/);
    assert.match(result.body, /"status":"streaming"/);
    assert.match(result.body, /"status":"complete"/);
    assert.match(result.body, /event: done/);
    assert.equal(assistant.getSnapshot().entry.inputText, 'typed input');
  } finally {
    await app.close();
  }
});

test('the existing live feed delivers Learning results and snapshots for later visitors', async () => {
  const app = require('fastify')();
  const assistant = fixture();
  app.decorate('selectionAssistant', assistant);
  await app.register(require('@fastify/sensible'));
  await app.register(routes);
  const url = await app.listen({ port: 0, host: '127.0.0.1' });
  const abort = new AbortController();
  try {
    const response = await fetch(`${url}/selection-assistant/stream`, { signal: abort.signal });
    const reader = response.body.getReader();
    let text = new TextDecoder().decode((await reader.read()).value);
    assert.match(text, /event: snapshot/);
    assert.match(text, /"entry":null/);
    const selected = assistant.run('sample text');
    while (!text.includes('"status":"complete"')) {
      const chunk = await reader.read();
      assert.equal(chunk.done, false);
      text += new TextDecoder().decode(chunk.value);
    }
    await selected.completion;
    assert.match(text, /"inputText":"sample text"/);
    assert.match(text, /"status":"streaming"/);
    abort.abort();
    const lateAbort = new AbortController();
    const late = await fetch(`${url}/selection-assistant/stream`, { signal: lateAbort.signal });
    const snapshot = new TextDecoder().decode((await late.body.getReader().read()).value);
    assert.match(snapshot, /"status":"complete"/);
    lateAbort.abort();
  } finally {
    abort.abort();
    await app.close();
  }
});

test('a legacy shortcut registers no Learning listener and manual submissions still work', async () => {
  const { word } = require('./fixtures/learning.cjs');
  providerMode = 'learning';
  const shortcutsPath = require.resolve('../apps/service/src/app/automation/selection-shortcuts/index.ts');
  const previous = require.cache[shortcutsPath];
  const envBefore = { ...process.env };
  let registrations = 0;
  require.cache[shortcutsPath] = { exports: {
    registerGlobalKeydownListener: () => { registrations++; return () => {}; },
  } };
  const app = require('fastify')();
  try {
    Object.assign(process.env, {
      SELECTION_ASSISTANT_API_KEY: config.apiKey,
      SELECTION_ASSISTANT_BASE_URL: config.baseUrl,
      SELECTION_ASSISTANT_MODEL: config.model,
      SELECTION_ASSISTANT_SHORTCUT: 'Ctrl+Alt+J',
      SELECTION_ASSISTANT_PROMPT_PATH: config.promptFilePath,
      SELECTION_ASSISTANT_LOG_PATH: path.join(temporaryRoot, 'learning-log.md'),
    });
    await app.register(require('../apps/service/src/app/plugins/selection-assistant.ts').default);
    await app.ready();
    assert.equal(registrations, 0);
    assert.equal('shortcut' in readSelectionAssistantConfig(), false);
    assert.deepEqual(app.selectionAssistant.getSnapshot(), { entry: null });

    // Repeating the same lookup must replace the incomplete snapshot without
    // a background request or a separate etymology generation.
    const before = requests.length;
    learningReply = { ...word('biography'), wordParts: null };
    const first = app.selectionAssistant.run('biography');
    assert.equal(app.selectionAssistant.run('overlap'), null);
    await first.completion;
    const stale = app.selectionAssistant.getSnapshot().entry;
    assert.equal(JSON.parse(stale.outputText).mnemonic, null);
    learningReply.wordParts = { kind: 'guide', sense: 'an account of a life', parts: [
      { chunk: 'bio‑', meaning: 'life' }, { chunk: '‑graphy', meaning: 'writing' },
    ] };
    const next = app.selectionAssistant.run('biography');
    await next.completion;
    const fresh = app.selectionAssistant.getSnapshot().entry;
    assert.notEqual(fresh.id, stale.id);
    assert.equal(JSON.parse(fresh.outputText).mnemonic.sense, 'an account of a life');
    assert.equal(JSON.parse(stale.outputText).mnemonic, null);
    assert.equal(requests.length, before + 2);
    assert.match(requests.at(-1).instructions, /spelling-aligned teaching breakdown/);

    assert.equal('shortcut' in fresh, false);
    learningReply = word();
  } finally {
    providerMode = 'success';
    await app.close();
    process.env = envBefore;
    if (previous) require.cache[shortcutsPath] = previous;
    else delete require.cache[shortcutsPath];
  }
});

test('actual Learning POST preserves verb forms through the provider, preview and completed lookup', async () => {
  const { word } = require('./fixtures/learning.cjs');
  const envBefore = { ...process.env };
  const app = require('fastify')();
  providerMode = 'learning';
  try {
    Object.assign(process.env, {
      SELECTION_ASSISTANT_API_KEY: config.apiKey, SELECTION_ASSISTANT_BASE_URL: config.baseUrl,
      SELECTION_ASSISTANT_MODEL: config.model, SELECTION_ASSISTANT_PROMPT_PATH: config.promptFilePath,
      SELECTION_ASSISTANT_LOG_PATH: path.join(temporaryRoot, 'verb-lookup-log.md'),
    });
    await app.register(require('@fastify/sensible'));
    await app.register(require('../apps/service/src/app/plugins/selection-assistant.ts').default);
    await app.register(routes);
    const forms = { pastTense: ['hid'], pastParticiple: ['hidden'] };
    for (const [headword, partsOfSpeech, verbForms, expected] of [
      ['hide', ['vt.'], forms, forms],
      ['walk', ['vi.'], { pastTense: ['walked'], pastParticiple: ['walked'] }, { pastTense: ['walked'], pastParticiple: ['walked'] }],
      ['learn', ['v.'], { pastTense: ['learned', 'learnt'], pastParticiple: ['learned', 'learnt'] }, { pastTense: ['learned', 'learnt'], pastParticiple: ['learned', 'learnt'] }],
      ['open', ['adj.'], forms, null], ['hide', ['vt.'], undefined, null],
    ]) {
      learningReply = { ...word(headword), partsOfSpeech, verbForms };
      const before = requests.length;
      const response = await app.inject({ method: 'POST', url: '/selection-assistant/run', payload: { inputText: headword } });
      assert.equal(response.statusCode, 200);
      const entries = response.body.split('\n').filter(line => line.startsWith('data: '))
        .map(line => JSON.parse(line.slice(6)).entry).filter(Boolean);
      assert.equal(entries.at(-1).status, 'complete');
      const lesson = JSON.parse(entries.at(-1).outputText);
      assert.equal(lesson.headword, headword);
      assert.deepEqual(lesson.verbForms, expected);
      assert.deepEqual(JSON.parse(entries.findLast(entry => entry.status === 'streaming').outputText).verbForms, expected);
      assert.equal(requests.length, before + 1);
      assert.match(requests.at(-1).instructions, /pastTense/);
      assert.equal(lesson.ipa, learningReply.ipa);
    }
  } finally { providerMode = 'success'; await app.close(); process.env = envBefore; }
});

test('Terra sends one request and Fastify delivers a usable row while the provider is paused', { timeout: 10000 }, async () => {
  const { createLessonPreview } = require('../shared/learning/lesson-preview.cjs');
  const app = require('fastify')();
  const before = requests.length;
  providerMode = 'paused';
  const assistant = fixture({
    generate: (text, publish, signal, ids) => generateSelectionAssistantResponse(
      { ...config, model: 'gpt-6.1-terra' }, buildSelectionAssistantPrompts(config.promptFilePath, text),
      createLessonPreview(text, publish), signal, ids),
  });
  app.decorate('selectionAssistant', assistant);
  await app.register(routes);
  const url = await app.listen({ port: 0, host: '127.0.0.1' });
  try {
    const response = await fetch(url + '/selection-assistant/run', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ inputText: 'reinforce' }), signal: AbortSignal.timeout(5000),
    });
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    let data = '';
    while (!data.includes('"status":"streaming"')) {
      const chunk = await reader.read();
      assert(!chunk.done);
      data += chunk.value;
    }
    assert.match(data, /Use reinforce in a prac/);
    assert.doesNotMatch(data, /chinese|scene|complete|Ignored reasoning/);
    assert.deepEqual(assistant.logs, []);
    releaseProvider();
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      data += chunk.value;
    }
    assert.match(data, /"status":"complete"/);
    assert.match(data, /"responseId":"resp_fixture"/);
    assert.match(data, /"requestId":"req_text"/);
    assert.equal(assistant.logs.length, 1);
    assert.equal(requests.length, before + 1);
    const request = requests.at(-1);
    assert.equal(request.model, 'gpt-6.1-terra');
    assert.deepEqual(request.reasoning, { effort: 'none' });
    assert.deepEqual(request.text, { format: { type: 'text' }, verbosity: 'low' });
    assert(request.stream && request.store === true);
  } finally {
    releaseProvider?.();
    providerMode = 'success';
    await app.close();
  }
});

test('aborting a manual request discards partial output and releases the busy lock', async () => {
  const assistant = fixture({ generate: async (_, publish, signal) => {
    publish('partial');
    await new Promise(resolve => signal.addEventListener('abort', resolve, { once: true }));
    publish('late');
    return 'stale';
  } });
  const task = assistant.run('first');
  await Promise.resolve();
  task.cancel();
  await task.completion;
  assert.deepEqual(assistant.logs, []);
  assert.equal(assistant.getSnapshot().entry.status, 'cancelled');
  assert.equal(assistant.getSnapshot().entry.outputText, '');
  assert(!assistant.entries.some(x => x.outputText === 'late'));
  const next = assistant.run('second');
  next.cancel();
  await next.completion;
});

test('Stop targets one selection, frees the runner immediately and ignores late provider activity', async () => {
  const app = require('fastify')();
  const jobs = [];
  const assistant = fixture({ generate: (text, publish, signal) => new Promise(resolve => {
    jobs.push({ text, publish, signal, resolve });
    publish('partial ' + text);
  }) });
  app.decorate('selectionAssistant', assistant);
  await app.register(routes);
  const stop = id => app.inject({ method: 'POST', url: '/selection-assistant/stop', payload: { id } });
  try {
    const selection = assistant.run('sample text');
    await new Promise(resolve => setImmediate(resolve));
    assert.equal((await stop('bad-id')).statusCode, 400);
    assert.equal(jobs[0].signal.aborted, false);
    assert.match((await stop(selection.entry.id)).body, /event: done/);
    assert.equal(jobs[0].signal.aborted, true);
    assert.equal(assistant.getSnapshot().entry.status, 'cancelled');
    const second = assistant.run('next');
    assert(second);
    await stop(selection.entry.id);
    jobs[0].publish('late');
    jobs[0].resolve('late');
    await selection.completion;
    assert.equal(assistant.getSnapshot().entry.id, second.entry.id);
    assert.equal(jobs[1].signal.aborted, false);
    assert.equal(assistant.run('third'), null);
    jobs[1].resolve('new result');
    await second.completion;
    assert.deepEqual(assistant.logs, ['new result']);
    assert.deepEqual(assistant.errors, []);
  } finally { await app.close(); }
});

test('closing a manual SSE POST aborts the provider and allows a replacement before it settles', { timeout: 6000 }, async () => {
  const app = require('fastify')();
  const aborted = Promise.withResolvers();
  const late = Promise.withResolvers();
  const assistant = fixture({ generate: async (text, publish, signal) => {
    if (text === 'next') return 'replacement';
    signal.addEventListener('abort', () => aborted.resolve(), { once: true });
    publish('partial');
    return late.promise;
  } });
  app.decorate('selectionAssistant', assistant);
  await app.register(require('@fastify/sensible'));
  await app.register(routes);
  const url = await app.listen({ port: 0, host: '127.0.0.1' });
  const run = (inputText, id) => fetch(url + '/selection-assistant/run', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id, inputText }),
  });
  try {
    const id = require('node:crypto').randomUUID();
    const response = await run('first', id);
    assert.equal(assistant.getSnapshot().entry.id, id);
    await response.body.cancel();
    await aborted.promise;
    const next = await run('next');
    assert.equal(next.status, 200);
    assert.match(await next.text(), /replacement/);
    late.resolve('stale');
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(assistant.getSnapshot().entry.outputText, 'replacement');
    assert.deepEqual(assistant.logs, ['replacement']);
  } finally {
    late.resolve('stale');
    await app.close();
  }
});
