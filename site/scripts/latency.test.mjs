import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createWorker } from '../.sites-runtime/fixture.mjs';
import { hostedFixture, testOrigin } from './hosted-fixture.mjs';

test('hosted Learn signs a complete scene before the text tail and reuses its GIF without another provider request', async t => {
  const fixture = hostedFixture();
  t.after(fixture.close);
  const origin = testOrigin();
  const seed = { kind: 'word', headword: 'simmer', simple: 'Cook gently just below boiling.', scene: 'A pot bubbles gently while a chef stirs it.' };
  const rest = { ipa: '/sɪmər/', correction: null, suggestion: 'simmer', casual: 'cook gently', similar: [],
    explanation: 'Small bubbles rise gently.', mnemonic: null, examples: ['Let the soup simmer.'],
    chinese: { meaning: 'Hidden fixture', explanation: 'Hidden fixture' } };
  const frame = event => new TextEncoder().encode('data: ' + JSON.stringify(event) + '\n\n');
  let textStream, imageCalls = 0, modelChecks = 0;
  const worker = createWorker(async (url, init) => {
    if (url.includes('/models/')) { modelChecks++; throw new Error('Serial model probe'); }
    const body = JSON.parse(init.body);
    if (!body.tools) {
      assert.match(body.instructions, /Write kind, headword, simple and scene FIRST/);
      return new Response(new ReadableStream({ start(stream) {
        textStream = stream;
        stream.enqueue(frame({ type: 'response.output_text.delta', delta: JSON.stringify(seed).slice(0, -1) + ',' }));
      } }));
    }
    imageCalls++;
    assert.equal(body.tools[0].size, 'auto');
    assert.equal(body.tools[0].quality, 'high');
    assert.equal(body.tools[0].complexity, 'high');
    assert.equal(body.tools[0].frame_count, 9);
    assert.equal(body.tools[0].frame_duration_ms, 200);
    const bytes = Buffer.from('47494638396101000100800000ffffff00000021f90400190000002c000000000100010000020244010021f90400190000002c00000000010001000002024c01003b', 'hex');
    return Response.json({ status: 'completed', output: [{ type: 'image_generation_call', status: 'completed', result: bytes.toString('base64') }] });
  });
  const request = (path, data) => worker.fetch(new Request(new URL('/api/' + path, origin), {
    method: 'POST', headers: { origin, 'content-type': 'application/json', 'oai-authenticated-user-id': fixture.user }, body: JSON.stringify(data),
  }), fixture.secrets);
  const reader = (await request('selection-assistant/run', { inputText: 'simmer' })).body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  async function nextEntry() {
    for (;;) {
      let end;
      while ((end = buffer.indexOf('\n\n')) >= 0) {
        const lines = buffer.slice(0, end).split('\n'); buffer = buffer.slice(end + 2);
        const line = lines.find(line => line.startsWith('data: '));
        const entry = line && JSON.parse(line.slice(6)).entry;
        if (entry) return entry;
      }
      const chunk = await reader.read();
      if (chunk.done) return null;
      buffer += chunk.value;
    }
  }
  let early;
  while (!(early = await nextEntry()).image) assert.notEqual(early.status, 'complete');
  assert.equal(early.status, 'streaming');
  assert(!early.outputText.includes('chinese'));
  const image = async () => {
    const response = await request('learn/images/run', early.image);
    return JSON.parse((await response.text()).split('\n').find(line => line.startsWith('data: ')).slice(6));
  };
  const cold = await image();
  assert.equal(cold.phase, 'complete');
  assert.equal(cold.cacheHit, false);
  assert(Number.isFinite(cold.providerRoundTripMs));
  assert.equal(imageCalls, 1, 'image completes while the text provider is still gated');
  textStream.enqueue(frame({ type: 'response.output_text.delta', delta: JSON.stringify(rest).slice(1) }));
  textStream.enqueue(frame({ type: 'response.completed' })); textStream.close();
  let final;
  while ((final = await nextEntry()).status !== 'complete') assert.equal(final.status, 'streaming');
  assert.deepEqual(final.image, early.image, 'finishing text must not remount or regenerate the GIF');
  const warm = await image();
  assert.equal(warm.id, cold.id);
  assert.equal(warm.cacheHit, true);
  assert.equal(warm.providerRoundTripMs, undefined);
  assert.equal(imageCalls, 1);
  assert.equal(modelChecks, 0);
});
