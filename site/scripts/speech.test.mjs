import assert from 'node:assert/strict';
import test from 'node:test';
import { createWorker } from '../.sites-runtime/fixture.mjs';
import { hostedFixture, testOrigin } from './hosted-fixture.mjs';
import { speechFixture } from './speech-fixture.mjs';
import { openAIBase } from '../worker/web-providers.mjs';

function setup() {
  const { connection, secrets, user } = hostedFixture();
  const origin = testOrigin();
  const fixture = speechFixture();
  const calls = [];
  let result = fixture.response;
  const worker = createWorker(async (url, init) => {
    calls.push({ destination: url === openAIBase + '/live/sessions', upgrade: init.headers.Upgrade,
      scoped: init.headers.authorization === 'Bearer ' + connection.apiKey, redirect: init.redirect });
    return result;
  });
  const api = (input, who = user, from = origin, path = '/api/learn/speech/run') =>
    worker.fetch(new Request(new URL(path, origin), {
      method: input ? 'POST' : 'GET', body: input && JSON.stringify(input),
      headers: { origin: from, 'content-type': 'application/json', 'oai-authenticated-user-id': who },
    }), secrets);
  return { ...fixture, connection, api, calls, respond(value) { result = value; } };
}

test('authenticated web key only, Live defaults, silent input, streamed PCM and verified finalization', async () => {
  const s = setup();
  s.connection.commandBase = testOrigin();
  s.connection.commandKey = crypto.randomUUID();
  assert.equal((await (await s.api(null, undefined, undefined, '/api/capabilities')).json()).speech, true);
  const res = await s.api({ text: 'omni' });
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.match(res.headers.get('content-type'), /^text\/event-stream/);
  const body = await res.text();
  assert.deepEqual(s.calls, [{ destination: true, upgrade: 'websocket', scoped: true, redirect: 'manual' }]);
  assert.match(body, /event: format[\s\S]*pcm16le[\s\S]*event: audio[\s\S]*event: done[\s\S]*"verified":true/);
  for (const secret of [s.connection.apiKey, s.connection.commandKey, 'omni']) assert(!body.includes(secret));
  const { session } = s.sent[0];
  assert.equal(session.model, 'gpt-live-1.1');
  assert.equal(session.audio.output.voice, 'marin');
  assert.equal(session.audio.format.rate, 24000);
  assert.equal(session.delegation.type, 'client');
  assert.equal(session.store, false);
  assert.match(session.input[0].content[0].text, /"omni"$/);
  assert.deepEqual(Buffer.from(s.sent[1].audio, 'base64'), Buffer.alloc(960));
  assert.equal(s.sent.at(-1).type, 'session.close');
  assert(s.closed());
});

test('invalid body, wrong visitor, cross-origin and legacy keys never contact a provider', async () => {
  const s = setup();
  const input = { text: 'omni' };
  assert.equal((await s.api(input, '')).status, 401);
  assert.equal((await s.api(input, 'other')).status, 409);
  assert.equal((await s.api(input, undefined, testOrigin())).status, 403);
  for (const data of [{}, { text: ' ' }, { text: 'x'.repeat(601) }, { ...input, model: 'override' }])
    assert.equal((await s.api(data)).status, 400);
  s.connection.baseUrl = testOrigin();
  assert.equal((await s.api(input)).status, 409);
  assert.equal(s.calls.length, 0);
});

test('fixed failure categories, no upstream payloads, model switching or redirects', async () => {
  for (const [status, code, error] of [[401, 'key'], [403, 'access'], [429, 'quota', 'insufficient_quota'],
    [400, 'model', 'model_not_found'], [302, 'endpoint'], [200, 'endpoint'], [503, 'upstream']]) {
    const s = setup();
    s.respond(Response.json({ error: { code: error, message: 'private detail' } }, { status }));
    const body = await (await s.api({ text: 'omni' })).text();
    assert(body.includes(JSON.stringify({ code })), body);
    assert(!body.includes('private detail'));
    assert.equal(s.calls.length, 1);
  }
  for (const [name, code] of [['access','access'], ['disconnect','network'], ['format','format']]) {
    const s = setup();
    const body = await (await s.api({ text: 'mock-' + name })).text();
    assert(body.includes(JSON.stringify({ code })), body);
    assert(!body.includes('private detail') && !body.includes('event: done'));
    assert(s.closed());
  }
});

test('abandoning a generation closes the socket and stops silent input', async () => {
  const s = setup();
  const reader = (await s.api({ text: 'mock-hang' })).body.getReader();
  await reader.read();
  await new Promise(resolve => setImmediate(resolve));
  await reader.cancel();
  assert(s.closed());
  const count = s.sent.length;
  await new Promise(resolve => setTimeout(resolve, 40));
  assert.equal(s.sent.length, count);
});
