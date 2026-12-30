const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readFileSync } = require('node:fs');
const { mkdtemp, rm } = require('node:fs/promises');
const { createServer } = require('node:http');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { transformSync } = require('esbuild');
require.extensions['.ts'] = (module, filename) => module._compile(transformSync(readFileSync(filename, 'utf8'), { loader: 'ts', format: 'cjs' }).code, filename);
const { word, gif } = require('./fixtures/learning.cjs');
const { createLessonPreview, readMemoryScene } = require('../shared/learning/lesson-preview.cjs');

test('only complete meaning and scene fields authorize early media, even with byte-sized deltas', () => {
  const seed = { kind: 'word', headword: 'bank', simple: 'The land beside a river.', scene: 'A duck climbs onto a river bank, then slides back.' };
  const prefix = JSON.stringify(seed).slice(0, -1);
  let ready;
  const preview = createLessonPreview('bank', (_snapshot, scene) => { ready = scene; });
  for (let i = 1; i <= prefix.length; i++) {
    preview(prefix.slice(0, i));
    assert.equal(ready, undefined, 'an unterminated scene property cannot dispatch');
  }
  preview(prefix + ',');
  assert.deepEqual(ready, seed, 'dispatch does not wait for examples, mnemonic or concealed text');
  for (const change of [{ kind: 'sentence' }, { kind: 'interpretation' }, { simple: '' }, { scene: null }, { scene: '\u6c49' }])
    assert.equal(readMemoryScene({ ...seed, ...change }), undefined);
  assert.equal(readMemoryScene({ ...seed, scene: 'fixture-secret' }, ['fixture-secret']), undefined);
});

test('native Learn dispatches before lesson completion, shares the job, and cancels early jobs on Stop', { timeout: 15000 }, async t => {
  const before = { ...process.env };
  const root = await mkdtemp(path.join(tmpdir(), 'learn-latency-'));
  let finishText, finishImage, imageStarted, current = word('simmer'), finalFields = {}, calls = 0, modelChecks = 0;
  const frame = event => 'data: ' + JSON.stringify(event) + '\n\n';
  const provider = createServer(async (req, res) => {
    let raw = ''; for await (const chunk of req) raw += chunk;
    if (req.method === 'GET') { modelChecks++; res.end('{}'); return; }
    const body = JSON.parse(raw);
    if (body.tools) {
      calls++;
      assert.equal(body.tools[0].size, 'auto');
      assert.equal(body.tools[0].quality, 'high');
      assert.equal(body.tools[0].complexity, 'high');
      assert.equal(body.tools[0].frame_count, 9);
      assert.equal(body.tools[0].frame_duration_ms, 200);
      finishImage = () => {
        if (res.writableEnded || res.destroyed) return;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ status: 'completed', output: [{ type: 'image_generation_call', status: 'completed', result: gif().toString('base64') }] }));
      };
      imageStarted();
      return;
    }
    assert.match(body.instructions, /Write kind, headword, simple and scene FIRST/);
    const { kind, headword, simple, scene, ...rest } = current;
    const prefix = JSON.stringify({ kind, headword, simple, scene }).slice(0, -1) + ',';
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.write(frame({ type: 'response.output_text.delta', delta: prefix }));
    finishText = () => res.end(frame({ type: 'response.output_text.delta', delta: JSON.stringify({ ...rest, ...finalFields }).slice(1) }) + frame({ type: 'response.completed', response: { output: [] } }));
  });
  await new Promise(resolve => provider.listen(0, '127.0.0.1', resolve));
  Object.assign(process.env, { SCRIPTS_ROOT: root, SELECTION_ASSISTANT_API_KEY: 'test-only',
    SELECTION_ASSISTANT_BASE_URL: `http://127.0.0.1:${provider.address().port}/v1`,
    SELECTION_ASSISTANT_PROMPT_PATH: path.resolve('apps/service/src/assets/selection-assistant.prompt.md'),
    SELECTION_ASSISTANT_LOG_PATH: path.join(root, 'lesson.md') });
  for (const key of Object.keys(process.env)) if (key.startsWith('LEARN_IMAGE_')) delete process.env[key];
  const app = require('fastify')();
  await app.register(require('@fastify/sensible'));
  require('../apps/service/src/app/services/commands/sse.ts').registerSseShutdown(app);
  await app.register(require('../apps/service/src/app/plugins/selection-assistant.ts').default);
  await app.register(require('../apps/service/src/app/routes/selection-assistant.ts').default);
  await app.register(require('../apps/service/src/app/routes/learning-images.ts').default);
  t.after(async () => {
    finishText?.(); finishImage?.();
    provider.closeAllConnections(); await app.close();
    await new Promise(resolve => provider.close(resolve));
    process.env = before; await rm(root, { recursive: true, force: true });
  });
  const request = options => app.inject({ headers: { host: 'localhost' }, ...options });
  const capability = (await request({ url: '/learn/images/capabilities' })).json();
  assert.equal(capability.available, true);
  assert.equal(modelChecks, 0, 'capabilities do not add a provider round trip before cache lookup');
  const start = async () => {
    const ready = new Promise(resolve => {
      const off = app.selectionAssistant.subscribe(entry => { if (entry.imageScene) { off(); resolve(entry); } });
    });
    const lesson = request({ url: '/selection-assistant/run', method: 'POST', payload: { inputText: 'simmer' } }).then(r => r);
    const entry = await ready;
    assert.equal(entry.status, 'streaming');
    assert(!entry.outputText.includes('chinese'));
    const started = new Promise(resolve => { imageStarted = resolve; });
    const image = request({ url: '/learn/images/run', method: 'POST',
      headers: { host: 'localhost', 'x-cyberfish-learning-token': capability.writeToken }, payload: { entryId: entry.id } }).then(r => r);
    await started;
    assert.equal(app.selectionAssistant.getSnapshot().entry.status, 'streaming');
    return { entry, lesson, image };
  };
  const first = await start();
  finishImage();
  const image = await first.image;
  assert.match(image.body, /"phase":"complete"/);
  assert.match(image.body, /"cacheHit":false/);
  assert.match(image.body, /"providerRoundTripMs":\d+/);
  assert.equal(app.selectionAssistant.getSnapshot().entry.status, 'streaming');
  finishText(); await first.lesson;
  assert.equal(app.selectionAssistant.getSnapshot().entry.status, 'complete');
  const warm = await request({ url: '/learn/images/run', method: 'POST', headers: { host: 'localhost', 'x-cyberfish-learning-token': capability.writeToken }, payload: { entryId: first.entry.id } });
  assert.match(warm.body, /"cacheHit":true/);
  assert.doesNotMatch(warm.body, /"providerRoundTripMs"/);
  assert.equal(calls, 1, 'completion reuses the early job and does not bill twice');
  current = { ...current, simple: 'A different contextual meaning.' };
  const second = await start();
  await request({ url: '/selection-assistant/stop', method: 'POST', payload: { id: second.entry.id } });
  finishImage(); await second.image; await second.lesson;
  assert.equal(app.selectionAssistant.getSnapshot().entry.status, 'cancelled');
  assert.equal(app.selectionAssistant.getSnapshot().entry.imageScene, undefined);
  assert.equal(calls, 2);
  current = { ...current, simple: 'A third precise meaning.' };
  finalFields = { simple: 'A changed meaning in the final lesson.' };
  const changed = await start();
  finishText(); await changed.lesson;
  finishImage(); await changed.image;
  assert.equal(app.selectionAssistant.getSnapshot().entry.status, 'error');
  assert.equal(app.selectionAssistant.getSnapshot().entry.imageScene, undefined);
  assert.equal(calls, 3, 'a changed final sense cancels instead of regenerating');
  assert.equal(modelChecks, 0);
});
