import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openAIBase, nextReasoning, commandProvider } from './web-providers.mjs';
import { createWebService } from './server.mjs';

const secret = () => randomBytes(32).toString('hex');
const endpoint = () => 'https:' + '//' + randomUUID() + '.invalid';
const commands = ['xgd-qwen-chat-llm-test', 'xgd-qwen-chat-omni-test', 'xgd-qwen-embed-test', 'xgd-qwen-rerank-test'];

test('authenticated allowlist and Learning use only configured routes with isolated keys', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'web-service-test-'));
  const config = {
    FISH_WEB_TOKEN: secret(), FISH_WEB_STORE_KEY: secret(), FISH_WEB_DATA: directory, FISH_WEB_MODEL: 'sample',
    FISH_WEB_COMMANDS: commands.join(','), FISH_WEB_COMMAND_BASE: endpoint(), FISH_WEB_LEARNING_BASE: endpoint(),
  };
  const commandKey = secret(), learningKey = secret();
  const requests = [];
  const field = 'fixture';
  const lesson = { kind: 'word', headword: field, partsOfSpeech: ['noun'], ipa: null, correction: null, suggestion: field, casual: field,
    similar: [], simple: field, explanation: field, wordParts: null, mnemonic: field, examples: [field],
    contrast: field, scene: field, chinese: { meaning: field, explanation: field } };
  let echo = false;
  const transport = async (url, init) => {
    const payload = JSON.parse(init.body);
    const learning = url === openAIBase + '/responses';
    requests.push({ route: new URL(url).pathname, keyOK: init.headers.authorization === 'Bearer ' +
      (learning ? learningKey : commandKey), model: payload.model, redirect: init.redirect });
    if (learning) {
      if (payload.reasoning.effort === 'none') return new Response('unsupported reasoning effort', { status: 400 });
      const delta = { type: 'response.output_text.delta', delta: JSON.stringify(lesson) };
      return new Response('data: ' + JSON.stringify(delta) + '\n\ndata: {"type":"response.completed"}\n\n');
    }
    if (url.endsWith('/embeddings')) return Response.json({ data: [1,2,3].map(n => ({ embedding: [n] })) });
    if (url.endsWith('/rerank')) return Response.json({ results: [{ index: 0, relevance_score: 0.9 }] });
    return Response.json({ choices: [{ message: { content: echo ? commandKey : 'fixture' } }] });
  };
  t.after(() => rm(directory, { recursive: true, force: true }));
  await assert.rejects(createWebService({ ...config, FISH_WEB_TOKEN: undefined }, transport));
  await assert.rejects(createWebService({ ...config, FISH_WEB_COMMANDS: 'unknown' }, transport));
  const app = await createWebService(config, transport);
  t.after(() => app.close());
  const headers = { authorization: 'Bearer ' + config.FISH_WEB_TOKEN, 'x-fish-subject': secret() };
  const post = async (url, payload, auth = headers) => {
    const r = await app.inject({ method: 'POST', url, headers: auth, payload });
    for (const value of [commandKey, learningKey, config.FISH_WEB_TOKEN, config.FISH_WEB_COMMAND_BASE,
      config.FISH_WEB_LEARNING_BASE]) assert(!r.body.includes(value));
    return r;
  };
  const settings = { model: 'sample', revision: 'new', commandKey, learningKey };
  assert.equal((await post('/settings', settings, {})).statusCode, 401);
  assert.equal((await post('/settings', settings, { ...headers, 'x-fish-subject': '../' })).statusCode, 401);
  assert.equal((await post('/settings', { ...settings, url: endpoint() })).statusCode, 400);
  assert.equal((await post('/settings', settings)).statusCode, 200);
  const path = name => '/commands/' + name + '/run';
  assert.equal((await post(path('text-stats'), { text: 'sample' })).statusCode, 404);
  assert.equal((await post(path(commands[0]), { text: 'unexpected' })).statusCode, 400);
  assert.equal((await post(path(commands[0]), {}, { ...headers, 'x-fish-subject': secret() })).statusCode, 409);
  assert.equal(requests.length, 0);
  for (const name of commands) {
    const response = await post(path(name), {});
    assert.match(response.body, /event: stdout/);
    assert.match(response.body, /event: exit/);
  }
  const chat = await post('/selection-assistant/run', { inputText: 'fixture' });
  const progress = chat.body.split('\n').filter(line => line.startsWith('data: ')).map(line =>
    JSON.parse(line.slice(6)).entry).find(entry => entry?.status === 'streaming');
  assert.deepEqual(JSON.parse(progress.outputText).partsOfSpeech, ['n.']);
  assert.equal(JSON.parse(progress.outputText).suggestion, field);
  assert(!progress.image && !progress.outputText.includes('chinese'));
  assert.match(chat.body, /"status":"complete"/);
  assert.deepEqual(requests.map(r => r.route), ['/chat/completions','/chat/completions','/embeddings','/rerank','/v1/responses','/v1/responses']);
  assert(requests.every(r => r.keyOK && r.redirect === 'error'));
  const originalLesson = { ...lesson };
  for (const [headword, partsOfSpeech, verbForms, expected] of [
    ['hide', ['vt.'], { pastTense: ['hid'], pastParticiple: ['hidden'] }, { pastTense: ['hid'], pastParticiple: ['hidden'] }],
    ['walk', ['vi.'], { pastTense: ['walked'], pastParticiple: ['walked'] }, { pastTense: ['walked'], pastParticiple: ['walked'] }],
    ['learn', ['v.'], { pastTense: ['learned', 'learnt'], pastParticiple: ['learned', 'learnt'] }, { pastTense: ['learned', 'learnt'], pastParticiple: ['learned', 'learnt'] }],
    ['open', ['adj.'], { pastTense: ['opened'], pastParticiple: ['opened'] }, null],
    ['hide', ['vt.'], undefined, null], ['hide', ['vt.'], { pastTense: 'hid', pastParticiple: ['hidden'] }, null],
  ]) {
    Object.assign(lesson, { headword, partsOfSpeech, verbForms });
    const response = await post('/selection-assistant/run', { inputText: headword });
    const entries = response.body.split('\n').filter(line => line.startsWith('data: '))
      .map(line => JSON.parse(line.slice(6)).entry).filter(Boolean);
    assert.equal(entries.at(-1).status, 'complete');
    assert.deepEqual(JSON.parse(entries.at(-1).outputText).verbForms, expected);
    assert.deepEqual(JSON.parse(entries.findLast(entry => entry.status === 'streaming').outputText).verbForms, expected);
  }
  Object.assign(lesson, originalLesson); delete lesson.verbForms;
  const independent = await createWebService({ ...config, FISH_WEB_COMMAND_BASE: undefined,
    FISH_WEB_LEARNING_BASE: undefined, FISH_WEB_COMMANDS: 'text-stats,' + commands[0] }, transport);
  t.after(() => independent.close());
  const other = { ...headers, 'x-fish-subject': secret() };
  const request = (url, payload) => independent.inject({ method: 'POST', url, payload, headers: other });
  const saved = (await request('/settings', { model: 'sample', revision: 'new', learningKey })).json();
  assert(saved.learningConfigured && !saved.commandsAvailable);
  assert.match((await request('/selection-assistant/run', { inputText: 'fixture' })).body, /"status":"complete"/);
  assert.match((await request(path('text-stats'), { text: 'fixture' })).body, /event: stdout/);
  assert.equal((await request(path(commands[0]), {})).statusCode, 409);
  assert.equal(nextReasoning('gpt-6.1-terra', 'none', 400, { param: 'reasoning', code: 'unsupported_parameter' }), null);
  assert.equal(commandProvider(openAIBase), '');
  echo = true;
  const changed = await createWebService({ ...config, FISH_WEB_COMMAND_BASE: endpoint() }, transport);
  t.after(() => changed.close());
  const flags = (await changed.inject({ method: 'GET', url: '/settings', headers })).json();
  assert(flags.learningConfigured && !flags.commandConfigured);
  const failed = await post(path(commands[0]), {});
  assert.match(failed.body, /event: failure/);
  assert.doesNotMatch(failed.body, /event: exit/);
});
