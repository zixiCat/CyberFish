import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createWebService } from './server.mjs';
import { openAIBase } from './web-providers.mjs';
import fixtures from '../../tests/fixtures/learning.cjs';

test('web service signs vocabulary scenes, authenticates cached GIFs and never sends a sentence for animation', async t => {
  const random = () => randomBytes(32).toString('hex');
  const dir = await mkdtemp(join(tmpdir(), 'lesson-images-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const key = random();
  const config = { FISH_WEB_STORE_KEY: random(), FISH_WEB_TOKEN: random(), FISH_WEB_DATA: dir, FISH_WEB_COMMANDS: 'text-stats' };
  let calls = 0;
  const transport = async (url, init) => {
    assert.ok(init.headers.authorization === 'Bearer ' + key);
    if (url === openAIBase + '/models/gpt-image-2.6-sunburst') return Response.json({});
    const input = JSON.parse(init.body);
    assert.equal(url, openAIBase + '/responses');
    assert.equal(input.store, true);
    if (!input.tools) {
      const result = input.input.endsWith('.') ? fixtures.sentence() :
        { ...fixtures.word(), kind: 'phrase', headword: input.input, examples: ['We can get rid of the clutter.'] };
      const delta = { type: 'response.output_text.delta', delta: JSON.stringify(result) };
      return new Response('data: ' + JSON.stringify(delta) + '\n\ndata: {"type":"response.completed","response":{"id":"resp_text"}}\n\n');
    }
    assert.equal(input.model, 'fixture');
    assert.equal(input.max_tool_calls, 1);
    assert.equal(input.tools[0].model, 'gpt-image-2.6-sunburst');
    assert.equal(input.tools[0].output_format, 'gif');
    assert.equal(input.tools[0].frame_count, 6);
    calls++;
    return Response.json({ status: 'completed', id: 'resp_gif', output: [
      { type: 'image_generation_call', status: 'completed', result: fixtures.gif().toString('base64') },
    ] }, { headers: { 'x-request-id': 'req_gif' } });
  };
  const app = await createWebService(config, transport);
  t.after(() => app.close());
  const headers = { authorization: 'Bearer ' + config.FISH_WEB_TOKEN, 'x-fish-subject': random() };
  const post = (url, payload) => app.inject({ headers, url, method: 'POST', payload });
  const get = (url, h = headers) => app.inject({ headers: h, url });
  const events = async (path, payload) => (await post(path, payload)).body.split('\n')
    .filter(line => line.startsWith('data: ')).map(line => JSON.parse(line.slice(6)));
  const learn = async inputText => (await events('/selection-assistant/run', { inputText })).at(-2).entry;
  const settings = (await post('/settings', { model: 'fixture', revision: 'new', learningKey: key,
    images: { LEARN_IMAGE_FRAMES: '6' } })).json();
  assert.equal(settings.learningConfigured, true);
  await post('/settings', { revision: settings.revision, model: 'fixture', learningKey: '' });
  assert.equal((await get('/settings')).json().images.LEARN_IMAGE_FRAMES, '6');
  const phrase = await learn('get rid of');
  const image = async () => (await events('/learn/images/run', phrase.image))[0];
  const result = await image();
  assert.equal(phrase.responseId, 'resp_text');
  assert.equal(result.responseId, 'resp_gif');
  assert.equal(result.requestId, 'req_gif');
  assert.equal(result.frames, 2);
  assert.equal((await image()).id, result.id);
  const media = '/learn/images/' + result.id + '.gif';
  assert.deepEqual((await get(media)).rawPayload, fixtures.loopingGifFixture());
  assert.equal((await get(media, {})).statusCode, 401);
  assert.equal((await get(media, { ...headers, 'x-fish-subject': random() })).statusCode, 404);
  const full = await learn('I want to get rid of these old clothes.');
  assert.equal(full.image, null);
  assert.deepEqual(JSON.parse(full.outputText).examples, []);
  assert.equal(calls, 1);
});

test('standalone Learning and its signed image overlap while duplicate Learning remains excluded', { timeout: 10000 }, async t => {
  const random = () => randomBytes(32).toString('hex');
  const dir = await mkdtemp(join(tmpdir(), 'lesson-overlap-'));
  const config = { FISH_WEB_STORE_KEY: random(), FISH_WEB_TOKEN: random(), FISH_WEB_DATA: dir, FISH_WEB_COMMANDS: 'text-stats' };
  const key = random(), headers = { authorization: 'Bearer ' + config.FISH_WEB_TOKEN, 'x-fish-subject': random(), 'content-type': 'application/json' };
  let source, calls = 0;
  const seed = { kind: 'word', headword: 'simmer', simple: 'Cook gently below boiling.', scene: 'A pot bubbles gently while a chef stirs.' };
  const { kind: _kind, headword: _word, simple: _simple, scene: _scene, ...rest } = fixtures.word();
  const frame = data => new TextEncoder().encode('data: ' + JSON.stringify(data) + '\n\n');
  const transport = async (url, init) => {
    assert.equal(url, openAIBase + '/responses', 'no model probe on the image critical path');
    const input = JSON.parse(init.body);
    if (input.tools) {
      calls++;
      return Response.json({ status: 'completed', output: [{ type: 'image_generation_call', status: 'completed', result: fixtures.gif().toString('base64') }] });
    }
    return new Response(new ReadableStream({ start(controller) {
      source = controller;
      controller.enqueue(frame({ type: 'response.output_text.delta', delta: JSON.stringify(seed).slice(0, -1) + ',' }));
    } }));
  };
  const app = await createWebService(config, transport);
  t.after(async () => { await app.close(); await rm(dir, { recursive: true, force: true }); });
  await app.inject({ method: 'POST', url: '/settings', headers, payload: { revision: 'new', learningKey: key, model: 'fixture' } });
  const origin = await app.listen({ port: 0, host: '127.0.0.1' });
  const request = (path, data) => fetch(origin + path, { method: 'POST', headers, body: JSON.stringify(data) });
  const response = await request('/selection-assistant/run', { inputText: 'simmer' });
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let text = '', ticket;
  while (!ticket) {
    const chunk = await reader.read(); assert(!chunk.done); text += chunk.value;
    for (const line of text.split('\n').filter(line => line.startsWith('data: '))) {
      try { ticket = JSON.parse(line.slice(6)).entry?.image || ticket; } catch { /* next transport chunk */ }
    }
  }
  assert(!text.includes('"status":"complete"'));
  assert.equal((await request('/selection-assistant/run', { inputText: 'duplicate' })).status, 429);
  const imageResponse = await request('/learn/images/run', ticket);
  assert.equal(imageResponse.status, 200);
  const image = JSON.parse((await imageResponse.text()).split('\n').find(line => line.startsWith('data: ')).slice(6));
  assert.equal(image.phase, 'complete');
  assert.equal(image.cacheHit, false);
  assert.equal(calls, 1, 'image finishes before the text provider is released');
  source.enqueue(frame({ type: 'response.output_text.delta', delta: JSON.stringify(rest).slice(1) }));
  source.enqueue(frame({ type: 'response.completed' })); source.close();
  for (;;) { const chunk = await reader.read(); if (chunk.done) break; text += chunk.value; }
  assert.match(text, /"status":"complete"/);
  const warm = await (await request('/learn/images/run', ticket)).text();
  assert.match(warm, /"cacheHit":true/);
  assert.equal(calls, 1);
});
