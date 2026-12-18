const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readFileSync } = require('node:fs');
const { mkdtemp, rm } = require('node:fs/promises');
const { createServer } = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { transformSync } = require('esbuild');
require.extensions['.ts'] = (module, filename) => module._compile(transformSync(readFileSync(filename, 'utf8'), { loader: 'ts', format: 'cjs' }).code, filename);
const { word, gif, loopingGifFixture } = require('./fixtures/learning.cjs');
const { readLearningImageOptions } = require('../apps/service/src/app/services/learning/image-options.ts');
const { checkImageAccess, generateMemoryGif } = require('../apps/service/src/app/services/learning/image-provider.ts');

const imageReply = bytes => ({ id: 'resp_gif', status: 'completed', output: [
  { type: 'image_generation_call', status: 'completed', result: bytes.toString('base64') },
] });

test('the real Responses client uses supported fields, verifies model access, and never falls back after entitlement errors', async () => {
  const requests = [];
  let failure = 0;
  const provider = createServer(async (request, response) => {
    let data = ''; for await (const chunk of request) data += chunk;
    requests.push({ path: request.url, body: data ? JSON.parse(data) : null });
    response.setHeader('Content-Type', 'application/json');
    response.setHeader('x-request-id', 'req_mock');
    response.statusCode = failure || 200;
    response.end(JSON.stringify(failure ? { error: { message: 'No entitlement', type: 'access_error' } }
      : request.method === 'GET' ? { id: request.url.split('/').at(-1), object: 'model' }
      : imageReply(gif())));
  });
  await new Promise(resolve => provider.listen(0, '127.0.0.1', resolve));
  const config = { model: 'gpt-6.1-terra', apiKey: 'fixture-only', baseUrl: `http://127.0.0.1:${provider.address().port}/v1` };
  const options = readLearningImageOptions({});
  try {
    assert.equal((await checkImageAccess(config, options)).available, true);
    assert.equal(requests.at(-1).path, '/v1/models/gpt-image-2.6-sunburst');
    const withoutAssociation = word(); delete withoutAssociation.mnemonic;
    assert.deepEqual(await generateMemoryGif(config, options, withoutAssociation, new AbortController().signal), gif());
    assert.equal(requests.at(-1).path, '/v1/responses');
    const body = requests.at(-1).body;
    assert.equal(body.store, true);
    assert.equal(body.model, config.model);
    assert.deepEqual(body.reasoning, { effort: 'none' });
    assert.deepEqual(body.tool_choice, { type: 'image_generation' });
    assert.equal(body.max_tool_calls, 1);
    assert.equal(body.tools.length, 1);
    const [sent] = body.tools;
    assert.equal(sent.type, 'image_generation');
    assert.equal(sent.action, 'generate');
    assert.equal(sent.model, 'gpt-image-2.6-sunburst');
    assert.equal(sent.complexity, 'high'); assert.equal(sent.quality, 'high');
    assert.equal(sent.n, undefined); assert.equal(sent.output_format, 'gif');
    assert.equal(sent.frame_count, 9); assert.equal(sent.frame_duration_ms, 200);
    for (const forbidden of ['reasoning', 'reasoning_effort', 'stream', 'partial_images', 'output_compression']) assert.equal(sent[forbidden], undefined);
    assert.match(body.input, /reinforce/); assert.match(body.input, /real subject motion/);
    assert.match(body.input, /Japanese anime style/);
    assert.match(body.input, /full-color manga/);
    assert.match(body.input, /colored shadows/);
    assert.match(body.input, /cel shading/);
    assert.ok(body.input.includes(withoutAssociation.scene));
    assert.ok(body.input.includes(withoutAssociation.simple));
    const selected = { ...options, model: 'gpt-image-2.6-flare', quality: 'medium', size: '1024x1024', frame_count: 4, frame_duration_ms: 500 };
    await generateMemoryGif(config, selected, word(), new AbortController().signal);
    await generateMemoryGif(config, { ...selected, model: 'gpt-image-2.6-sunburst' }, word(), new AbortController().signal);
    assert.deepEqual(requests.at(-1).body.tools[0], { ...requests.at(-2).body.tools[0], model: 'gpt-image-2.6-sunburst' });
    failure = 403;
    const before = requests.length;
    const ids = {};
    await assert.rejects(generateMemoryGif(config, options, word(), new AbortController().signal, ids));
    assert.deepEqual(ids, { requestId: 'req_mock' });
    assert.equal(requests.length, before + 1, 'no retries or unrelated-model downgrade');
    assert.match((await checkImageAccess(config, options)).message, /GIF preview access/);
    failure = 401;
    assert.match((await checkImageAccess(config, options)).message, /API key was rejected/);
  } finally { await new Promise(resolve => provider.close(resolve)); }
});

test('the app route checks local ownership/current entry and streams one cached animation with its preview', async () => {
  const envBefore = { ...process.env };
  const workspace = await mkdtemp(path.join(os.tmpdir(), 'cyberfish-image-route-'));
  const bytes = gif();
  let calls = 0;
  const provider = createServer(async (request, response) => {
    for await (const _chunk of request) { /* Drain request. */ }
    response.setHeader('Content-Type', 'application/json');
    if (request.method === 'GET') response.end(JSON.stringify({ id: request.url.split('/').at(-1), object: 'model' }));
    else { calls++; response.setHeader('x-request-id', 'req_image'); response.end(JSON.stringify(imageReply(bytes))); }
  });
  await new Promise(resolve => provider.listen(0, '127.0.0.1', resolve));
  Object.assign(process.env, { SCRIPTS_ROOT: workspace, SELECTION_ASSISTANT_API_KEY: 'fixture-only',
    SELECTION_ASSISTANT_BASE_URL: `http://127.0.0.1:${provider.address().port}/v1` });
  for (const key of Object.keys(process.env)) if (key.startsWith('LEARN_IMAGE_')) delete process.env[key];
  const app = require('fastify')();
  await app.register(require('@fastify/sensible'));
  require('../apps/service/src/app/services/commands/sse.ts').registerSseShutdown(app);
  let entry = { id: 'fixture-entry', status: 'complete', inputText: 'reinforce', outputText: JSON.stringify(word()) };
  app.decorate('selectionAssistant', { getSnapshot: () => ({ entry }) });
  try {
    await app.register(require('../apps/service/src/app/routes/learning-images.ts').default);
    const request = options => app.inject({ headers: { host: 'localhost' }, ...options });
    assert.equal((await request({ url: '/learn/images/capabilities', remoteAddress: '192.0.2.10' })).statusCode, 403);
    const capability = (await request({ url: '/learn/images/capabilities' })).json();
    assert.equal(capability.available, true);
    assert.equal(capability.model, 'gpt-image-2.6-sunburst');
    const run = (entryId, token = capability.writeToken) => request({ method: 'POST', url: '/learn/images/run', headers: { host: 'localhost', 'x-cyberfish-learning-token': token }, payload: { entryId } });
    assert.equal((await run(entry.id, 'invalid')).statusCode, 403);
    assert.equal((await run('stale-result')).statusCode, 409);
    const response = await run(entry.id);
    assert.equal(response.statusCode, 200);
    assert.match(response.body, /"phase":"loading"/);
    assert.match(response.body, /"phase":"complete"/);
    const events = response.body.split('\n').filter(line => line.startsWith('data: ')).map(line => JSON.parse(line.slice(6)));
    const final = events.find(event => event.phase === 'complete');
    assert.equal(final.requestId, 'req_image');
    assert.equal(final.responseId, 'resp_gif');
    assert.ok(!response.body.includes(bytes.toString('base64')));
    assert.equal(final.width, 1); assert.equal(final.height, 1);
    assert.equal(final.durationMs, 500);
    assert.equal((await request({ url: final.url + '?loop=0' })).headers['content-type'], 'image/gif');
    assert.deepEqual((await request({ url: final.url })).rawPayload, loopingGifFixture());
    assert.equal((await request({ url: final.previewUrl })).statusCode, 200);
    await run(entry.id); assert.equal(calls, 1);
    const phrase = { ...word(), kind: 'phrase', headword: 'get rid of', examples: ['Get rid of those old clothes.'] };
    entry = { ...entry, id: 'phrase', inputText: phrase.headword, outputText: JSON.stringify(phrase) };
    assert.match((await run(entry.id)).body, /"phase":"complete"/);
    await run(entry.id);
    assert.equal(calls, 2);
    entry = { ...entry, id: 'sentence', inputText: 'I want to get rid of these old clothes.',
      outputText: JSON.stringify({ ...phrase, kind: 'sentence' }) };
    assert.equal((await run(entry.id)).statusCode, 400);
    assert.equal(calls, 2);
    entry = { ...entry, status: 'loading' };
    assert.equal((await run(entry.id)).statusCode, 409);
    assert.equal((await request({ url: '/learn/images/invalid.gif' })).statusCode, 400);
  } finally {
    await app.close(); process.env = envBefore;
    await new Promise(resolve => provider.close(resolve));
    await rm(workspace, { recursive: true, force: true });
  }
});

test('incomplete, failed, missing and extra image results cannot count as a completed GIF', () => {
  const { memoryGifResult, recordProviderIds } = require('../shared/learning/responses.cjs');
  const reply = imageReply(gif());
  for (const bad of [{ status: 'incomplete' }, { error: {} }, { output: [] },
    { output: [{ ...reply.output[0], status: 'failed' }] }, { output: [...reply.output, ...reply.output] }])
    assert.equal(memoryGifResult({ ...reply, ...bad }), undefined);
  const metadata = {};
  recordProviderIds(metadata, 'req_private', 'resp_private', 'private');
  recordProviderIds(metadata, 'not an ID', 'prompt');
  assert.deepEqual(metadata, {});
});
