import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createWorker } from '../.sites-runtime/fixture.mjs';
import { hostedFixture, testOrigin } from './hosted-fixture.mjs';
import { openAIBase, defaultTextModel } from '../worker/web-providers.mjs';
import { xgdNames } from '../worker/web-operations.mjs';

const { user, secrets, connection } = hostedFixture();
const origin = testOrigin(), custom = testOrigin(), target = testOrigin() + '/v1';
const ai = randomUUID(), qwen = randomUUID(), legacy = connection.apiKey;
connection.baseUrl = custom;
const calls = [];
let fail = false;
const app = createWorker(async (url, init) => {
  const learning = url === openAIBase + '/responses';
  calls.push({ learning, keyOK: init.headers.authorization === 'Bearer ' + (learning ? ai : qwen),
    targetOK: learning || url.startsWith(target + '/'), redirect: init.redirect });
  if (fail === 'redirect') return new Response(qwen, { status: 307, headers: { location: custom } });
  if (fail) throw new Error(custom + ai);
  if (learning) {
    const answer = { kind: 'sentence', headword: 'test', suggestion: 'test', casual: 'test', similar: [],
      simple: 'test', explanation: 'test', chinese: { meaning: 'fixture', explanation: 'fixture' } };
    return Response.json({ status: 'completed',
      output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(answer) }] }] });
  }
  if (url.endsWith('/embeddings')) return Response.json({ data: [1,2,3].map(i => ({ embedding: [i] })) });
  if (url.endsWith('/rerank')) return Response.json({ results: [{ index: 1, relevance_score: .65 }] });
  return Response.json({ choices: [{ message: { content: 'fixture' } }] });
});
async function api(path, data, who = user, status = 200) {
  const res = await app.fetch(new Request(new URL('/api/' + path, origin), {
    method: data ? 'POST' : 'GET', body: data ? JSON.stringify(data) : undefined,
    headers: { origin, 'content-type': 'application/json', 'oai-authenticated-user-id': who },
  }), secrets);
  assert.equal(res.status, status);
  const result = await res.text();
  for (const privateValue of [ai, qwen, legacy, custom, target, openAIBase]) assert(!result.includes(privateValue));
  return result;
}
const settings = async who => JSON.parse(await api('settings', undefined, who));
async function update(fields, status = 200, who = user) {
  const doc = await settings(who);
  return JSON.parse(await api('settings', { revision: doc.revision, ...fields }, who, status));
}
const learn = (status, who) => api('selection-assistant/run', { inputText: 'test case' }, who, status);
const run = name => 'commands/' + name + '/run';
const builtIn = () => api(run('text-stats'), { text: 'two words' });
assert((await settings()).legacyLearning);
assert(!(await settings()).learningConfigured);
await learn(409);
assert((await update({ model: 'fixture-new', learningKey: '' })).legacyLearning);
await learn(409);
assert.equal(calls.length, 0);
const clean = await update({ learningKey: ai }, 200, 'new');
assert(clean.learningConfigured && !clean.commandBaseConfigured && clean.model === defaultTextModel);
assert.match(await learn(200, 'new'), /"status":"complete"/);
await update({ learningKey: ai, provider: custom }, 400);
assert((await update({ learningKey: ai })).learningConfigured);
assert.match(await learn(), /"status":"complete"/);
assert.match(await builtIn(), /event: stdout/);
await api(run(xgdNames[0]), {}, user, 409);
await update({ commandKey: qwen }, 400);
await update({ commandBase: target, commandKey: ai }, 400);
for (const commandBase of [origin, 'file:fixture', target + '?x', openAIBase, target + '#fragment'])
  await update({ commandBase }, 400);
const both = await update({ commandBase: target, commandKey: qwen });
assert(both.commandConfigured && both.commandBaseConfigured && both.learningConfigured);
assert.deepEqual(await settings(), both);
assert(!(await settings('new')).commandConfigured);
await update({ commandBase: testOrigin() }, 400);
await update({ commandBase: testOrigin(), commandKey: qwen }, 400);
await update({ clearBase: true }, 400);
const kept = await update({ learningKey: '', commandKey: '', commandBase: '' });
assert(kept.commandConfigured && kept.commandBaseConfigured && kept.learningConfigured);
await api(run(xgdNames[0]), { text: 'unexpected' }, user, 400);
for (const name of xgdNames) assert.match(await api(run(name), {}), /event: stdout/);
assert.match(await learn(), /"status":"complete"/);
fail = 'redirect';
assert.match(await api(run(xgdNames[0]), {}), /event: failure/);
fail = true;
assert.match(await learn(), /"errorCode":"network"/);
assert.match(await api(run(xgdNames[0]), {}), /event: failure/);
assert.match(await builtIn(), /event: stdout/);
fail = false;
const cleared = await update({ clearCommand: true, clearBase: true });
assert(!cleared.commandConfigured && !cleared.commandBaseConfigured && cleared.learningConfigured);
assert.match(await learn(), /"status":"complete"/);
assert(calls.every(call => call.keyOK && call.targetOK && call.redirect === 'manual'));
assert.equal(calls.filter(call => !call.learning).length, 6);
console.log('Key-only OpenAI, legacy quarantine, 4 XGD routes, isolation and fault tests passed.');
