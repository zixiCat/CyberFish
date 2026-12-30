import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { hostedFixture, testOrigin } from './hosted-fixture.mjs';
import { createWorker } from '../.sites-runtime/fixture.mjs';

const { secrets, user, close } = hostedFixture();
const origin = testOrigin();
import { openAIBase as base } from '../worker/web-providers.mjs';
const key = randomUUID();
const headers = { origin, 'oai-authenticated-user-id': user, 'content-type': 'application/json' };
const answer = { kind: 'word', headword: 'test', suggestion: 'test', casual: 'test', similar: [],
  simple: 'trial', explanation: 'A trial.', examples: ['This is a test.'],
  chinese: { meaning: 'Hidden fixture', explanation: 'Hidden fixture' } };
const output = JSON.stringify(answer);
const full = { id: 'resp_lesson', status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: output }] }] };
const frame = event => 'data: ' + JSON.stringify(event) + '\r\n\r\n';
const done = frame({ type: 'response.completed', response: full });
const complete = frame({ type: 'response.completed' });
const calls = [];
let reply;
const worker = createWorker(async (url, init) => {
  calls.push({ url, options: JSON.parse(init.body), redirect: init.redirect, auth: init.headers.authorization === 'Bearer ' + key });
  if (init.redirect === 'error') throw new TypeError('Unsupported redirect mode');
  return reply(calls.at(-1).options);
});
async function api(path, data) {
  const response = await worker.fetch(new Request(new URL('/api/' + path, origin), {
    method: data ? 'POST' : 'GET', body: data && JSON.stringify(data), headers,
  }), secrets);
  assert.equal(response.status, 200);
  const body = await response.text();
  assert(!body.includes(base) && !body.includes(key));
  return body;
}
const settings = async () => JSON.parse(await api('settings'));
const saved = await settings();
const update = { model: 'sample-model', learningKey: key, clearLearning: false, revision: saved.revision };
await api('settings', update);
const fresh = await settings();
assert(fresh.learningConfigured && fresh.learningAvailable && fresh.model === update.model);
assert(JSON.parse(await api('capabilities')).learning);

async function check(mock, code = '', attempts = 1) {
  reply = mock;
  calls.length = 0;
  const response = await api('selection-assistant/run', { inputText: 'test' });
  const events = response.split('\n').filter(s => s.startsWith('data: ')).map(s => JSON.parse(s.slice(6)));
  const entry = events.at(-2).entry;
  assert.equal(calls.length, attempts);
  for (const call of calls) {
    assert(call.url === base + '/responses' && call.redirect === 'manual' && call.auth);
    assert.equal(call.options.model, update.model);
    assert(call.options.stream && call.options.store === true);
  }
  if (attempts === 2) assert(calls[0].options.reasoning && !('reasoning' in calls[1].options));
  if (code) {
    assert.equal(entry.status, 'error');
    assert.equal(entry.errorCode, code);
    assert.equal(entry.outputText, '');
    assert.equal(entry.image, undefined, 'a failed lesson cannot retain an early image ticket');
  } else {
    assert.equal(entry.status, 'complete');
    assert.equal(JSON.parse(entry.outputText).headword, 'test');
  }
  return entry;
}
const savedLesson = await check(() => new Response(done, { headers: { 'x-request-id': 'req_lesson' } }));
assert.equal(savedLesson.requestId, 'req_lesson');
assert.equal(savedLesson.responseId, 'resp_lesson');
assert.equal((await check(() => Response.json(full))).responseId, 'resp_lesson');
for (const status of [301, 302, 303, 307, 308]) {
  await check(() => new Response(key, { status, headers: { location: testOrigin() } }), 'endpoint');
}
await check(() => new Response(frame({ type: 'response.output_text.done', text: '  ' + output }) + complete));
await check(({ reasoning }) => reasoning ?
  Response.json({ error: { param: 'reasoning.effort', code: 'unsupported_parameter' } }, { status: 400 }) :
  new Response(done), '', 2);
await check(() => new Response(frame({ type: 'response.output_text.delta', delta: 'broken' }) + done));
await check(() => new Response(frame({ type: 'response.output_text.delta', delta: output })), 'incomplete');
const earlyScene = JSON.stringify({ kind: 'word', headword: 'simmer', simple: 'Cook gently below boiling.',
  scene: 'A pot bubbles gently while a chef stirs.' }).slice(0, -1) + ',';
await check(() => new Response(frame({ type: 'response.output_text.delta', delta: earlyScene }) +
  frame({ type: 'response.incomplete' })), 'incomplete');
await check(() => new Response(frame({ type: 'response.incomplete' })), 'incomplete');
await check(() => new Response(frame({ type: 'response.failed', response: { error: { code: 'invalid_api_key' } } })), 'key');
await check(() => new Response(frame({ type: 'error', code: 'insufficient_quota' })), 'quota');
await check(() => new Response('data: malformed\n\n'), 'format');
await check(() => new Response(done.replace('trial', key)), 'format');
await check(() => new Response(done.replace('trial', base)), 'format');
await check(() => { throw new Error(key); }, 'network');
for (const [status, code, expected] of [[401, '', 'key'], [403, '', 'access'], [404, '', 'endpoint'],
  [404, 'model_not_found', 'model'], [400, 'invalid_request_error', 'request'],
  [429, 'insufficient_quota', 'quota'], [429, '', 'rate'], [503, '', 'upstream']]) {
  await check(() => Response.json({ error: { code, message: key + base } }, { status }), expected);
}
reply = () => new Response(done);
const noSignal = new Request(new URL('/api/selection-assistant/run', origin), {
  method: 'POST', headers, body: JSON.stringify({ inputText: 'test' }),
});
Object.defineProperty(noSignal, 'signal', { value: undefined });
const result = await worker.fetch(noSignal, secrets);
assert.equal(result.status, 200);
assert.match(await result.text(), /"status":"complete"/);
assert.deepEqual(await settings(), fresh);
const terra = { ...update, learningKey: '', model: 'gpt-6.1-terra', revision: fresh.revision };
await api('settings', terra);
const run = () => worker.fetch(new Request(new URL('/api/selection-assistant/run', origin), {
  method: 'POST', headers, body: JSON.stringify({ inputText: 'test' }),
}), secrets);
let upstream;
calls.length = 0;
reply = () => new Response(new ReadableStream({ start(controller) { upstream = controller; } }));
const reader = (await run()).body.pipeThrough(new TextDecoderStream()).getReader();
const nextEntry = async () => {
  const { value } = await reader.read();
  return JSON.parse(value.split('data: ')[1].split('\n')[0]).entry;
};
assert.equal((await nextEntry()).status, 'loading');
const split = output.indexOf('trial') + 3;
const delta = chunk => frame({ type: 'response.output_text.delta', delta: chunk });
const first = new TextEncoder().encode(delta(output.slice(0, split)));
for (const byte of first) upstream.enqueue(Uint8Array.of(byte));
const partial = await nextEntry();
assert.equal(partial.status, 'streaming');
assert.equal(JSON.parse(partial.outputText).simple, 'tri');
assert(!partial.image && !partial.outputText.includes('chinese'));
upstream.enqueue(new TextEncoder().encode(delta(output.slice(split)) + done));
upstream.close();
assert.equal((await nextEntry()).status, 'streaming');
const final = await nextEntry();
assert.equal(final.status, 'complete');
assert.equal(final.id, partial.id);
assert(final.image);
assert.equal(calls.length, 1);
const options = calls[0].options;
assert.equal(options.model, terra.model);
assert.deepEqual(options.text, { format: { type: 'text' }, verbosity: 'low' });
assert.deepEqual(options.reasoning, { effort: 'none' });
assert(options.stream && options.store === true);
calls.length = 0;
reply = () => Response.json({ error: { param: 'reasoning.effort', code: 'unsupported_value' } }, { status: 400 });
assert.match(await (await run()).text(), /"errorCode":"request"/);
assert.equal(calls.length, 1);
reply = () => new Response(delta(output.slice(0, split)) + frame({ type: 'response.incomplete' }));
const interrupted = await (await run()).text();
assert.match(interrupted, /"status":"streaming"/);
assert.match(interrupted, /"errorCode":"incomplete"/);
assert.doesNotMatch(interrupted, /"image"|"status":"complete"/);
const secretOutput = output.replace('trial', key);
const mid = secretOutput.indexOf(key) + 12;
reply = () => new Response(delta(secretOutput.slice(0, mid)) + delta(secretOutput.slice(mid)) + complete);
const hidden = await (await run()).text();
assert(!hidden.includes(key.slice(0, 10)));
assert.match(hidden, /"errorCode":"format"/);
let cancelled = false;
const abortWorker = createWorker(async (_, init) => {
  init.signal.addEventListener('abort', () => { cancelled = true; });
  return new Response(new ReadableStream({ start(controller) {
    init.signal.addEventListener('abort', () => controller.error(new Error()));
  } }));
});
const cancel = await abortWorker.fetch(new Request(new URL('/api/selection-assistant/run', origin), {
  method: 'POST', headers, body: JSON.stringify({ inputText: 'test' }),
}), secrets);
await cancel.body.cancel();
assert(cancelled);
await close();
console.log('Hosted provider checks passed.');
