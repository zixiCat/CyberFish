import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { hostedFixture, testOrigin } from './hosted-fixture.mjs';
import { Script } from 'node:vm';
import production from '../dist/server/index.js';
const { worker, secrets, connection, user } = hostedFixture();
const origin = testOrigin();
async function call(path, data, subject = user, from = origin) {
  const response = await worker.fetch(new Request(new URL(path, origin), {
    method: data ? 'POST' : 'GET', body: data && JSON.stringify(data),
    headers: { origin: from, 'oai-authenticated-user-id': subject, 'content-type': 'application/json' },
  }), secrets);
  const text = await response.text();
  assert(!text.includes(connection.apiKey) && !text.includes(connection.baseUrl));
  return { text, code: response.status, data: () => JSON.parse(text) };
}
const page = await call('/');
const main = page.text.match(/src="(main\.[a-f0-9]+\.js)"/)[1];
const client = (await call(main)).text;
assert.equal(await (await production.fetch(new Request(new URL(main, origin)), {})).text(), client);
const css = (await call(page.text.match(/href="(main\.[a-f0-9]+\.css)"/)[1])).text;
assert(client.includes('prefers-reduced-motion: reduce') && client.includes('copyHighlight.attachCopyHighlight') && css.includes('fish-copy:focus-visible') && css.includes('white-space:nowrap'));
assert.equal((await production.fetch(new Request(new URL('/api/commands/stream', origin)), {})).status, 401);
new Script(client);
assert.doesNotMatch(client, /Memory note|Practice notebook|Saved practice items|cyberfish-practice-v1|Open Settings|fish-brand|Notes and built-in commands/);
assert.match(client, /Search CyberFish/);
assert.match(client, /const webBuild="[a-f0-9]{8}"/);
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url)));
assert.ok(version && client.includes('const release="CyberFish v' + version + '"'));
assert.ok(client.includes("h('span', { className: 'fish-muted' }, release)"));
assert.doesNotMatch(client, /'Web build ' \+ webBuild/);
assert.match(client, /Keyboard shortcuts/);
assert.match(client, /Command output/);
assert.match(client, /"data-layout":"workspace"/);
assert(client.includes('Filter commands') && client.includes('Mnemonic: ') && !client.includes('FISH_WEB_'));
assert((await call('/sw.js')).text.includes(main));
const path = '/api/settings';
assert.equal((await call(path, undefined, '')).code, 401);
assert.equal((await call(path, {}, user, 'null')).code, 403);
const doc = (await call(path)).data();
assert(doc.hosted && doc.learningConfigured && doc.learningAvailable);
assert.equal((await call(path, undefined, 'second-user')).data().learningConfigured, false);
const empty = (await call('/api/capabilities', undefined, 'second-user')).data();
assert.equal(empty.learning, false);
assert.equal(empty.message, '');
const update = { revision: doc.revision, model: 'changed', learningKey: '', clearLearning: false };
assert.equal((await call(path, { ...update, provider: testOrigin() })).code, 400);
assert.equal((await call(path, { ...update, provider: 'file:fixture', clearLearning: true })).code, 400);
assert.equal((await call(path, update)).code, 200);
assert.equal((await call(path, update)).code, 409);
assert.equal((await call(path)).data().model, 'changed');
assert.equal((await call('/api/capabilities')).data().learning, true);
async function learn(inputText) {
  const result = await call('/api/selection-assistant/run', { inputText });
  const entries = result.text.split('\n').filter(line => line.startsWith('data: ')).map(line => JSON.parse(line.slice(6)).entry).filter(Boolean);
  assert.equal(entries.at(-1).status, 'complete');
  const lesson = JSON.parse(entries.at(-1).outputText);
  const preview = entries.findLast(entry => entry.status === 'streaming');
  assert.deepEqual(JSON.parse(preview.outputText).partsOfSpeech, lesson.partsOfSpeech);
  assert.deepEqual(JSON.parse(preview.outputText).verbForms, lesson.verbForms);
  assert.deepEqual(JSON.parse(preview.outputText).mnemonic, lesson.mnemonic);
  const images = entries.filter(entry => entry.image).map(entry => entry.image.signature);
  assert.equal(new Set(images).size, lesson.kind === 'sentence' ? 0 : 1,
    'streamed and completed lessons share one image ticket');
  return lesson;
}
assert.deepEqual((await learn('open')).partsOfSpeech, ['vt.', 'vi.']);
for (const [input, pastTense, pastParticiple] of [
  ['hide', ['hid'], ['hidden']], ['walk', ['walked'], ['walked']],
  ['learn', ['learned', 'learnt'], ['learned', 'learnt']],
]) assert.deepEqual((await learn(input)).verbForms, { pastTense, pastParticiple });
assert(client.includes("field('Past', verbForms.pastTense.join(' / '), 'Past tense')"));
assert(client.includes("field('Past participle', verbForms.pastParticiple.join(' / '))"));
const word = await learn('hypothetical');
assert.equal(word.verbForms, null);
assert.deepEqual(word.mnemonic.parts.map(part => part.chunk), ['hypo-', '-thet-', '-ical']);
assert.equal(word.mnemonic.sense, 'based on a supposition');
assert.equal(word.examples.length, 2);
assert.deepEqual(word.partsOfSpeech, ['adj.']);
const nonce = await learn('nonce');
assert.deepEqual(nonce.partsOfSpeech, ['n.']);
const phrase = await learn('get rid of');
assert.deepEqual(phrase.partsOfSpeech, ['v. phr.']);
assert.deepEqual(nonce.mnemonic, { kind: 'mnemonic',
  parts: [{ chunk: 'N', meaning: 'number' }, { chunk: 'once', meaning: 'one time' }], sense: 'a value used only once' });
assert.deepEqual((await learn('went')).mnemonic.parts, [{ chunk: 'went', meaning: 'yesterday I went home' }]);
assert.equal(phrase.mnemonic, 'Carry the last box of clutter out the door.');
assert.match(client, /Mnemonic/);
assert.doesNotMatch(client, /'Etymology'|Root guide · /);
assert.doesNotMatch(client, /No reliable split/);
const sentence = await learn('A hypothetical case.');
assert.deepEqual(sentence.examples, []);
assert.deepEqual(sentence.partsOfSpeech, []);
assert.equal(sentence.mnemonic, null);
assert.match((await call('/api/commands/stream')).text, /Set command URL in Settings/);
assert.match((await call('/api/commands/word-parts/run', { text: 'hypothetical' })).text, /based on a supposition/);
assert.match((await call('/api/commands/text-stats/run', { text: 'One two three' })).text, /words\\"\s*:\s*3/);
assert.equal((await call('/api/commands/unknown/run', {})).code, 404);
assert.equal((await call('/api/commands/text-stats/run', { text: 'ok', extra: 1 })).code, 400);
assert.equal((await call('/api/commands/xgd-qwen-embed-test/run', {})).code, 409);
assert.equal((await call('/api/commands/text-stats/run', { text: 'ok' }, '')).code, 401);
const current = (await call(path)).data();
assert.equal((await call(path, { ...update, revision: current.revision, clearLearning: true })).data().learningConfigured, false);
assert.equal((await call('/api/selection-assistant/run', { inputText: 'word' })).code, 409);
process.stdout.write('Hosted Site checks passed.\n');
