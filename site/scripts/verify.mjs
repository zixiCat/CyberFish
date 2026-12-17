import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fixture } from './fixture.mjs';

const state = await fixture(process.argv[2], true);
const { worker, origin, secrets } = state;
const key = randomBytes(20).toString('hex');
async function call(path, user, data, headers = {}, env = secrets) {
  const req = new Request(new URL('/api/' + path, origin), {
    method: data ? 'POST' : 'GET',
    headers: { 'oai-authenticated-user-id': user, origin, 'content-type': 'application/json', ...headers },
    body: data && JSON.stringify(data),
  });
  const response = await worker.fetch(req, env);
  const text = await response.text();
  for (const secret of [key, secrets.FISH_WEB_TOKEN, secrets.FISH_WEB_ORIGIN]) assert(!text.includes(secret));
  return { code: response.status, text, json: () => JSON.parse(text) };
}
try {
  const webAsset = async path => (await worker.fetch(new Request(new URL(path, origin)), secrets)).text();
  const page = await webAsset('/');
  const shell = await webAsset('/sw.js');
  const main = page.match(/src="(main\.[a-f0-9]+\.js)"/)?.[1];
  assert(main && shell.includes(main) && shell.includes('/api/'));
  const client = await webAsset(main);
  assert(client.includes('Filter commands') && client.includes('Text model'));
  assert(!client.includes('FISH_WEB_') && !client.includes(secrets.FISH_WEB_TOKEN));
  const assets = JSON.parse(await readFile(new URL('../worker/assets.json', import.meta.url), 'utf8'));
  const vendor = Object.entries(assets).find(([name]) => /^\/main\.[a-f0-9]+\.js$/.test(name))[1];
  const hosts = text => [...text.matchAll(/https?:\/\/([\w.-]+)/g)].map(match => match[1]);
  // The original vendor bundle contains React documentation and SVG namespace references.
  assert.deepEqual(hosts(client), hosts(Buffer.from(vendor.body, 'base64').toString()));
  assert.equal((await call('settings', '')).code, 401);
  assert.equal((await call('capabilities', 'one')).json().speech, false);
  assert.equal((await call('learn/speech/run', 'one', { text: 'omni' })).code, 404);
  assert.equal((await call('settings', 'one', {}, { origin: 'null' })).code, 403);
  assert.equal((await call('settings', 'one', null, {}, { FISH_WEB_TOKEN: secrets.FISH_WEB_TOKEN })).code, 503);
  assert.equal((await call('settings', 'one', null, {}, { ...secrets, FISH_WEB_TOKEN: randomBytes(32).toString('hex') })).code, 503);
  assert.equal((await call('commands/random/run', 'one', {})).code, 503);
  assert.equal((await call('commands/text-stats/run', 'one', { text: 'abc', args: [] })).code, 400);
  assert.equal((await call('commands/text-stats/run', 'one', { text: 'abc' }, { 'sec-fetch-site': 'cross-site' })).code, 403);
  const changes = { revision: 'new', model: 'sample-model', learningKey: key, commandKey: randomBytes(20).toString('hex') };
  const docs = await Promise.all([call('settings', 'one', changes), call('settings', 'one', changes)]);
  assert.deepEqual(docs.map(d => d.code).sort(), [200, 409]);
  await state.restart();
  const mine = (await call('settings', 'one')).json();
  assert.equal(mine.model, changes.model);
  assert(mine.learningConfigured && mine.commandConfigured);
  const other = (await call('settings', 'two', null, { 'x-fish-subject': 'one' })).json();
  assert(!other.learningConfigured && !other.commandConfigured && other.revision === 'new');
  for (const file of await readdir(state.directory)) assert(!(await readFile(join(state.directory, file))).includes(key));
  const cleared = (await call('settings', 'one', { revision: mine.revision, model: mine.model, clearCommand: true })).json();
  assert(!cleared.commandConfigured && cleared.learningConfigured);
  assert.match((await call('commands/stream', 'one')).text, /event: commands/);
  const result = await call('commands/text-stats/run', 'one', { text: 'one two\nthree' });
  assert.match(result.text, /event: stdout/);
  assert.match(result.text, /words\\"\s*:\s*3/);
  assert.match(result.text, /event: exit\ndata: {"code":0}/);
  assert.match(result.text, /event: done/);
  process.stdout.write('Worker integration passed: identity, denial, persistence, isolation, command output.\n');
} finally { await state.close(); }
