import assert from 'node:assert/strict';
import { hostedFixture, testOrigin } from './hosted-fixture.mjs';
import { imageDefaults } from '../worker/image-settings.mjs';
import { inspectGif } from '../worker/gif-format.mjs';
const { worker, secrets, user, calls } = hostedFixture();
const origin = testOrigin();
const request = (path, data, who = user) => worker.fetch(new Request(new URL('/api/' + path, origin), {
  method: data ? 'POST' : 'GET', body: data && JSON.stringify(data),
  headers: { origin, 'oai-authenticated-user-id': who, 'content-type': 'application/json' },
}), secrets);
const events = async (path, data, who) => (await (await request(path, data, who)).text()).split('\n')
  .filter(line => line.startsWith('data: ')).map(line => JSON.parse(line.slice(6)));
const run = async ticket => (await events('learn/images/run', ticket))[0];
const learn = async inputText => (await events('selection-assistant/run', { inputText })).at(-2).entry;
let settings = await (await request('settings')).json();
assert.deepEqual(settings.images, imageDefaults);
for (const input of ['monopoly', 'reinforce', 'get rid of', 'take care of', 'in the long run']) {
  const entry = await learn(input);
  const result = JSON.parse(entry.outputText);
  assert.equal(result.kind, input.includes(' ') ? 'phrase' : 'word');
  assert.ok(result.examples.length);
  if (result.kind === 'phrase') assert.ok(result.mnemonic === null || typeof result.mnemonic === 'string');
  const before = calls.length;
  const image = await run(entry.image);
  assert.equal(image.phase, 'complete');
  assert.equal(image.frames, 2);
  assert.equal(image.durationMs, 400);
  assert.equal((await run(entry.image)).id, image.id);
  assert.equal((await run({ ...entry.image, data: ['bad', ...entry.image.data.slice(1)] })).phase, 'error');
  assert.equal(calls.length, before + 1);
  assert.equal(image.responseId, 'resp_gif');
  assert.equal(image.requestId, 'req_gif');
  const body = calls.at(-1);
  assert.equal(body.store, true);
  assert.equal(body.model, entry.model);
  assert.equal(body.max_tool_calls, 1);
  assert.deepEqual(body.tool_choice, { type: 'image_generation' });
  assert.deepEqual(body.tools, [{ type: 'image_generation', action: 'generate', model: imageDefaults.LEARN_IMAGE_MODEL,
    output_format: 'gif', size: 'auto', complexity: 'high', quality: 'high', frame_count: 9,
    frame_duration_ms: 200, background: 'opaque', moderation: 'auto' }]);
  assert.ok(body.input.includes(input));
  const path = 'learn/images/' + image.id;
  assert.equal((await request(path + '.gif', null, '')).status, 401);
  assert.equal((await request(path + '.gif', null, 'other')).status, 404);
  const gif = await request(path + '.gif');
  assert.equal(gif.headers.get('content-type'), 'image/gif');
  const bytes = new Uint8Array(await gif.arrayBuffer());
  const preview = new Uint8Array(await (await request(path + '.preview.gif')).arrayBuffer());
  const loop = Buffer.from('21ff0b4e45545343415045322e300301000000', 'hex');
  assert.ok(Buffer.from(bytes).includes(loop), 'cached media loops indefinitely');
  assert.equal(Buffer.from(preview).includes(loop), false);
  assert.deepEqual(inspectGif(bytes).preview, preview);
  assert.throws(() => inspectGif(preview), /still/);
}
const sentence = await learn('I want to get rid of these old clothes.');
assert.deepEqual(JSON.parse(sentence.outputText).examples, []);
assert.equal(sentence.image, null);
const failure = await learn('mock-gif-failure');
assert.match((await run(failure.image)).message, /preview access/);
assert.equal(JSON.parse(failure.outputText).examples.length, 2);
assert.equal(calls.length, 6);
assert.equal((await run(failure.image)).phase, 'complete');
assert.equal(calls.length, 7);
const update = images => request('settings', { revision: settings.revision, images });
assert.equal((await update({ LEARN_IMAGE_MODEL: 'other' })).status, 400);
settings = await (await update({ LEARN_IMAGE_ENABLED: 'off' })).json();
assert.ok(settings.learningConfigured);
await update(undefined);
assert.equal((await (await request('settings')).json()).images.LEARN_IMAGE_ENABLED, 'off');
assert.equal((await run(failure.image)).phase, 'off');
assert.equal(calls.length, 7);
console.log('Hosted words, phrases, sentence, media, retries, settings and isolation passed.');
