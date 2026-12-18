const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { readFileSync } = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { parseEnv } = require('node:util');
const { EventEmitter } = require('node:events');
const http = require('node:http');
const { test } = require('node:test');
const { transformSync } = require('esbuild');

require.extensions['.ts'] = (module, filename) => module._compile(transformSync(readFileSync(filename, 'utf8'), {
  loader: 'ts', format: 'cjs', target: 'node22',
}).code, filename);

const routes = require('../apps/service/src/app/routes/settings.ts').default;
const { updateEnvDocument } = require('../apps/service/src/app/services/settings/env-document.ts');
const { buildSettingsUpdates } = require('../apps/web/src/app/features/settings/settings-types.ts');
const { loadWorkspaceEnvironment } = require('../desktop/workspace.cjs');
const { registerSettings } = require('../desktop/settings.cjs');
const selectionRoutes = require('../apps/service/src/app/routes/selection-assistant.ts').default;
const { registerSseShutdown, openSseStream, writeSseEvent } = require('../apps/service/src/app/services/commands/sse.ts');

const fixture = async (t, source = 'OPENAI_API_KEY=sentinel-private-key\nSELECTION_ASSISTANT_MODEL=original-model\n') => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'cyberfish-settings-'));
  const filePath = path.join(directory, '.env');
  await fs.writeFile(filePath, source);
  const app = require('fastify')();
  await app.register(require('@fastify/sensible'));
  await app.register(routes, { prefix: '/api', settingsFilePath: filePath });
  t.after(async () => { await app.close(); await fs.rm(directory, { recursive: true, force: true }); });
  const get = () => app.inject({ method: 'GET', url: '/api/settings' });
  const save = (document, updates, options = {}) => app.inject({
    method: 'POST', url: '/api/settings',
    headers: { 'x-cyberfish-settings-token': document.writeToken },
    payload: { revision: document.revision, updates }, ...options,
  });
  return { app, directory, filePath, get, save, read: async () => parseEnv(await fs.readFile(filePath, 'utf8')) };
};

test('Settings shows the build version before configuration loads', () => {
  const { renderSettings } = require('./fixtures/settings-dialog.cjs');
  assert.match(renderSettings(undefined, '9.8.7-beta.1'), /CyberFish v9\.8\.7-beta\.1/);
});

test('settings never return API keys or unlisted environment entries', async t => {
  const f = await fixture(t, 'OPENAI_API_KEY=sentinel-private-key\nPRIVATE_TOKEN=other-private-value\nSELECTION_ASSISTANT_MODEL=custom-model\n');
  const response = await f.get();
  assert.equal(response.statusCode, 200);
  assert.equal(response.headers['cache-control'], 'no-store');
  const document = response.json();
  assert.equal(document.fields.find(field => field.key === 'OPENAI_API_KEY').value, '');
  assert.equal(document.fields.find(field => field.key === 'OPENAI_API_KEY').configured, true);
  assert.equal(document.fields.find(field => field.key === 'SELECTION_ASSISTANT_MODEL').value, 'custom-model');
  assert.doesNotMatch(response.payload, /sentinel-private-key|PRIVATE_TOKEN|other-private-value/);
});

test('saving another setting preserves the existing key, comments, and unknown values', async t => {
  const source = '# My settings\nOPENAI_API_KEY="sentinel-private-key"\nCUSTOM_VALUE=keep-me\nSELECTION_ASSISTANT_MODEL=old\n';
  const f = await fixture(t, source);
  const response = await f.save((await f.get()).json(), { SELECTION_ASSISTANT_MODEL: 'new-model' });
  assert.equal(response.statusCode, 200);
  assert.equal(response.json().restartRequired, true);
  assert.equal((await f.read()).OPENAI_API_KEY, 'sentinel-private-key');
  assert.match(await fs.readFile(f.filePath, 'utf8'), /^# My settings\nOPENAI_API_KEY="sentinel-private-key"\nCUSTOM_VALUE=keep-me\n/);
  assert.doesNotMatch(response.payload, /sentinel-private-key/);
});

test('API keys can be replaced and explicitly cleared without being returned', async t => {
  const f = await fixture(t);
  const replacement = await f.save((await f.get()).json(), { OPENAI_API_KEY: 'replacement-private-key' });
  assert.equal(replacement.statusCode, 200);
  assert.equal((await f.read()).OPENAI_API_KEY, 'replacement-private-key');
  assert.doesNotMatch(replacement.payload, /replacement-private-key/);
  const cleared = await f.save(replacement.json(), { OPENAI_API_KEY: '' });
  assert.equal(cleared.statusCode, 200);
  assert.equal((await f.read()).OPENAI_API_KEY, '');
  assert.equal(cleared.json().fields.find(field => field.key === 'OPENAI_API_KEY').configured, false);
});

test('Commands shows both saved provider fields without exposing the local URL or key', async t => {
  const f = await fixture(t, 'XGD_LLM_BASE_URL=https://private.test/v1\nXGD_LLM_API_KEY=private-command-key\n');
  const response = await f.get();
  assert.doesNotMatch(response.payload, /private\.test|private-command-key/);
  const document = response.json();
  const html = require('./fixtures/settings-dialog.cjs').renderSettings(document);
  assert.match(html, /href="#settings-section-commands"/);
  assert.match(html, /id="settings-section-commands"/);
  for (const key of ['XGD_LLM_BASE_URL', 'XGD_LLM_API_KEY']) {
    const field = document.fields.find(item => item.key === key);
    assert.ok(field.secret && field.configured && field.value === '');
    assert.match(html, new RegExp(`<input(?=[^>]*id="setting-${key}")(?=[^>]*type="password")`));
  }
  assert.match(html, /Clear saved URL/);
  assert.match(html, /Clear saved key/);
  const draft = { XGD_LLM_BASE_URL: ' ', XGD_LLM_API_KEY: '', SELECTION_ASSISTANT_MODEL: 'model' };
  const updates = buildSettingsUpdates(document, draft, []);
  assert.deepEqual(updates, { SELECTION_ASSISTANT_MODEL: 'model' });
  assert.equal((await f.save(document, updates)).statusCode, 200);
  assert.equal((await f.read()).XGD_LLM_API_KEY, 'private-command-key');
  assert.equal((await f.read()).XGD_LLM_BASE_URL, 'https://private.test/v1');
});

test('local command provider settings persist, rotate and clear independently of OpenAI', async t => {
  const f = await fixture(t);
  const initial = (await f.get()).json();
  const draft = { XGD_LLM_BASE_URL: ' https://private.test/api/v1/// ', XGD_LLM_API_KEY: ' private-command-key ' };
  const saved = await f.save(initial, buildSettingsUpdates(initial, draft, []));
  assert.equal(saved.statusCode, 200);
  assert.doesNotMatch(saved.payload, /private\.test|private-command-key/);
  assert.equal(saved.json().restartRequired, true);
  const env = {};
  loadWorkspaceEnvironment(f.directory, env);
  assert.equal(env.XGD_LLM_BASE_URL, 'https://private.test/api/v1');
  assert.equal(env.XGD_LLM_API_KEY, 'private-command-key');
  const rotated = await f.save(saved.json(), { XGD_LLM_API_KEY: 'rotated-key' });
  assert.equal(rotated.statusCode, 200);
  assert.equal((await f.read()).XGD_LLM_API_KEY, 'rotated-key');
  const next = await f.save(rotated.json(), { XGD_LLM_BASE_URL: 'https://second.test', XGD_LLM_API_KEY: 'new-key' });
  assert.equal(next.statusCode, 200);
  assert.doesNotMatch(next.payload, /second\.test|new-key|rotated-key/);
  const cleared = await f.save(next.json(), buildSettingsUpdates(next.json(), {}, Object.keys(draft)));
  assert.equal(cleared.statusCode, 200);
  loadWorkspaceEnvironment(f.directory, env);
  assert.equal(env.XGD_LLM_BASE_URL, '');
  assert.equal(env.XGD_LLM_API_KEY, '');
  assert.equal(env.OPENAI_API_KEY, 'sentinel-private-key');
});

test('invalid destinations and silent command key transfers leave the workspace unchanged', async t => {
  const source = 'XGD_LLM_BASE_URL=https://private.test/v1\nXGD_LLM_API_KEY=private-command-key\n';
  const f = await fixture(t, source);
  const document = (await f.get()).json();
  for (const updates of [
    { XGD_LLM_BASE_URL: 'https://other.test' }, { XGD_LLM_BASE_URL: '' },
    { XGD_LLM_BASE_URL: '', XGD_LLM_API_KEY: 'new-key' },
    { XGD_LLM_API_KEY: 'invalid key' }, { XGD_LLM_API_KEY: "invalid'key" },
    ...['http://other.test', 'https://user:password@other.test', 'https://other.test/?key=secret',
      'https://other.test/#fragment', "https://other.test/'", 'https://{one,two}.test', 'invalid']
      .map(XGD_LLM_BASE_URL => ({ XGD_LLM_BASE_URL, XGD_LLM_API_KEY: 'new-key' })),
  ]) {
    const response = await f.save(document, updates);
    assert.equal(response.statusCode, 400);
    assert.doesNotMatch(response.payload, /private\.test|other\.test|private-command-key|new-key|password/);
  }
  assert.equal(await fs.readFile(f.filePath, 'utf8'), source);
  assert.equal((await f.save(document, { XGD_LLM_BASE_URL: 'https://other.test', XGD_LLM_API_KEY: '' })).statusCode, 200);
  assert.equal((await f.read()).XGD_LLM_API_KEY, '');
});

test('stale and concurrent saves cannot overwrite another edit', async t => {
  const f = await fixture(t);
  const document = (await f.get()).json();
  const responses = await Promise.all([
    f.save(document, { SELECTION_ASSISTANT_MODEL: 'first' }),
    f.save(document, { SELECTION_ASSISTANT_MODEL: 'second' }),
  ]);
  assert.deepEqual(responses.map(response => response.statusCode), [200, 409]);
  assert.equal((await f.read()).SELECTION_ASSISTANT_MODEL, 'first');
  const next = (await f.get()).json();
  await fs.appendFile(f.filePath, 'EXTERNAL_EDIT=keep\n');
  assert.equal((await f.save(next, { SELECTION_ASSISTANT_MODEL: 'third' })).statusCode, 409);
  assert.equal((await f.read()).EXTERNAL_EDIT, 'keep');
  assert.deepEqual((await fs.readdir(f.directory)), ['.env']);
});

test('configuration endpoints reject remote hosts, remote clients, and foreign origins', async t => {
  const f = await fixture(t);
  for (const options of [
    { headers: { host: 'attacker.example' } },
    { headers: { host: 'localhost', origin: 'https://attacker.example' } },
    { headers: { host: 'localhost', 'sec-fetch-site': 'cross-site' } },
    { remoteAddress: '203.0.113.1' },
  ]) {
    const response = await f.app.inject({ method: 'GET', url: '/api/settings', ...options });
    assert.equal(response.statusCode, 403);
    assert.doesNotMatch(response.payload, /sentinel-private-key/);
  }
  const local = await f.app.inject({ method: 'GET', url: '/api/settings', headers: { host: 'localhost:2222', origin: 'http://localhost:2222', 'sec-fetch-site': 'same-origin' } });
  assert.equal(local.statusCode, 200);
});

test('writes require the local write token and only accept known valid settings', async t => {
  const f = await fixture(t);
  const document = (await f.get()).json();
  assert.equal((await f.save(document, { OPENAI_API_KEY: 'not-saved' }, { headers: {} })).statusCode, 403);
  for (const updates of [
    { NODE_OPTIONS: '--unsafe' }, { OPENAI_API_KEY: 'line\nbreak' },
    { OPENAI_BASE_URL: 'javascript:bad' }, { OPENAI_BASE_URL: 'https://secret:credential@example.test' },
    { SELECTION_SPEAKER_MAX_INPUT_LENGTH: '0' }, { SELECTION_SPEAKER_MAX_INPUT_LENGTH: 'NaN' },
    { SELECTION_SPEAKER_SHORTCUT: 'Ctrl+not-a-key' }, {},
    { LEARN_IMAGE_MODEL: 'unreviewed-image-model' }, { LEARN_IMAGE_SIZE: '256x256' },
    { LEARN_IMAGE_COMPLEXITY: 'none' }, { LEARN_IMAGE_FRAMES: '50' },
  ]) assert.equal((await f.save(document, updates)).statusCode, 400);
  assert.equal((await f.read()).OPENAI_API_KEY, 'sentinel-private-key');
});

test('legacy Learning shortcuts stay inert across settings reads and saves', async t => {
  const f = await fixture(t, 'SELECTION_ASSISTANT_SHORTCUT=Alt+Shift+0\nSELECTION_SPEAKER_SHORTCUT=Alt+F8\nCYBERFISH_PALETTE_SHORTCUT=Alt+Space\n');
  const document = (await f.get()).json();
  assert.deepEqual(document.fields.filter(field => field.key.endsWith('_SHORTCUT')).map(field => field.value).sort(),
    ['Alt+F8', 'Alt+Space']);
  assert.equal((await f.save(document, { SELECTION_ASSISTANT_SHORTCUT: 'Ctrl+Alt+J' })).statusCode, 400);
  const saved = await f.save(document, { SELECTION_SPEAKER_SHORTCUT: 'Ctrl+Shift+0' });
  assert.equal(saved.statusCode, 200);
  assert.doesNotMatch(saved.body, /SELECTION_ASSISTANT_SHORTCUT|Alt\+Shift\+0/);
  assert.equal((await f.read()).SELECTION_ASSISTANT_SHORTCUT, 'Alt+Shift+0');
});

test('legacy desktop aliases are shown and cleared when the related setting changes', async t => {
  const f = await fixture(t, 'CYBERCAT_BASH_PATH=legacy-bash\nCYBERCAT_PALETTE_SHORTCUT=Alt+Space\n');
  const document = (await f.get()).json();
  assert.equal(document.fields.find(field => field.key === 'CYBERFISH_BASH_PATH').value, 'legacy-bash');
  const response = await f.save(document, { CYBERFISH_BASH_PATH: '' });
  assert.equal(response.statusCode, 200);
  assert.equal((await f.read()).CYBERCAT_BASH_PATH, '');
  assert.equal((await f.read()).CYBERFISH_BASH_PATH, '');
  assert.equal((await f.read()).CYBERCAT_PALETTE_SHORTCUT, 'Alt+Space');
});

test('a missing file can be created and read failures do not expose internal details', async t => {
  const f = await fixture(t);
  await fs.unlink(f.filePath);
  const document = (await f.get()).json();
  assert.ok(document.fields.every(field => !field.configured));
  assert.equal((await f.save(document, { SELECTION_SPEAKER_VOICE: 'cedar' })).statusCode, 200);
  await fs.unlink(f.filePath);
  await fs.mkdir(f.filePath);
  const failure = await f.get();
  assert.equal(failure.statusCode, 500);
  assert.doesNotMatch(failure.payload, /EISDIR|cyberfish-settings-/);
});

test('document edits handle duplicate and multiline values while preserving unrelated quoted content', () => {
  const source = '# keep\r\nOPENAI_API_KEY="old\r\nkey"\r\nCUSTOM="literal\r\nOPENAI_API_KEY=inside-custom\r\nend"\r\nOPENAI_API_KEY=duplicate\r\n';
  const result = updateEnvDocument(source, { OPENAI_API_KEY: 'new-key', CYBERFISH_BASH_PATH: "C:\\Fish's app\\bash.exe" });
  const parsed = parseEnv(result);
  assert.equal(parsed.OPENAI_API_KEY, 'new-key');
  assert.equal(parsed.CUSTOM, 'literal\nOPENAI_API_KEY=inside-custom\nend');
  assert.equal(parsed.CYBERFISH_BASH_PATH, "C:\\Fish's app\\bash.exe");
  assert.doesNotMatch(result, /\r|duplicate|old\nkey/);
  assert.match(result, /^# keep\n/);
  assert.match(updateEnvDocument('OPENAI_API_KEY="old#key" # keep this note\n', { OPENAI_API_KEY: 'new' }), / # keep this note\n$/);
  assert.throws(() => updateEnvDocument('CUSTOM="unfinished\n', { OPENAI_API_KEY: 'new' }), /unfinished/);
});

test('unchanged and empty secret inputs preserve saved keys; clearing is explicit', () => {
  const document = { fields: [
    { key: 'OPENAI_API_KEY', secret: true, value: '', configured: true },
    { key: 'SELECTION_ASSISTANT_MODEL', secret: false, value: 'old' },
  ] };
  assert.deepEqual(buildSettingsUpdates(document, {}, []), {});
  assert.deepEqual(buildSettingsUpdates(document, { OPENAI_API_KEY: '  ', SELECTION_ASSISTANT_MODEL: 'new' }, []), { SELECTION_ASSISTANT_MODEL: 'new' });
  assert.deepEqual(buildSettingsUpdates(document, {}, ['OPENAI_API_KEY']), { OPENAI_API_KEY: '' });
});

test('desktop relaunches apply saved values and clears instead of inherited stale settings', async t => {
  const f = await fixture(t, 'OPENAI_API_KEY=new-key\nSELECTION_ASSISTANT_API_KEY=\n');
  const inherited = { OPENAI_API_KEY: 'old-key', SELECTION_ASSISTANT_API_KEY: 'stale-override', OTHER: 'preserved' };
  loadWorkspaceEnvironment(f.directory, inherited);
  assert.deepEqual(inherited, { OPENAI_API_KEY: 'new-key', SELECTION_ASSISTANT_API_KEY: '', OTHER: 'preserved' });
});

test('only the main CyberFish renderer can request a restart', async () => {
  const app = new EventEmitter();
  const calls = [];
  const mainFrame = {};
  const webContents = { mainFrame };
  let handler;
  app.relaunch = () => calls.push('relaunch');
  app.quit = () => calls.push('quit');
  registerSettings({ app, getWindow: () => ({ webContents, isDestroyed: () => false }), ipcMain: {
    handle: (name, callback) => { assert.equal(name, 'settings:restart'); handler = callback; },
    removeHandler: name => calls.push(`remove:${name}`),
  } });
  assert.throws(() => handler({ sender: {}, senderFrame: mainFrame }), /Unknown/);
  assert.throws(() => handler({ sender: webContents, senderFrame: {} }), /Unknown/);
  assert.equal(handler({ sender: webContents, senderFrame: mainFrame }), true);
  assert.equal(handler({ sender: webContents, senderFrame: mainFrame }), true);
  assert.deepEqual(calls, []);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(calls, ['relaunch', 'quit']);
  app.emit('will-quit');
  assert.equal(calls.at(-1), 'remove:settings:restart');
});

test('restart closes persistent Assistant and nested SSE streams before waiting for HTTP shutdown', async t => {
  const app = require('fastify')();
  const clients = [];
  let subscriptions = 0;
  let lastUpdate;
  let commandReply;
  registerSseShutdown(app);
  app.decorate('selectionAssistant', {
    getSnapshot: () => ({ entries: [] }),
    subscribe: callback => { subscriptions++; lastUpdate = callback; return () => { subscriptions--; }; },
  });
  await app.register(selectionRoutes);
  await app.register(async nested => {
    nested.get('/command-output', async (_request, reply) => {
      commandReply = reply;
      openSseStream(reply);
      writeSseEvent(reply, 'start', { name: 'fixture-command' });
    });
  });
  t.after(async () => {
    for (const client of clients) client.destroy();
    app.server.closeAllConnections();
    await app.close();
  });
  const address = await app.listen({ host: '127.0.0.1', port: 0 });
  const connect = url => new Promise((resolve, reject) => {
    const request = http.get(`${address}${url}`, { agent: false }, response => {
      response.once('data', () => resolve(response));
      response.on('error', reject);
      clients.push(response);
    });
    request.on('error', reject);
  });
  const assistant = await connect('/selection-assistant/stream');
  const output = await connect('/command-output');
  assert.equal(subscriptions, 1);
  assert.equal(assistant.readableEnded, false);
  assert.equal(output.readableEnded, false);
  let timeout;
  try {
    await Promise.race([
      app.close(),
      new Promise((_, reject) => { timeout = setTimeout(() => reject(new Error('Restart is blocked by an open SSE connection.')), 1000); }),
    ]);
  } finally { clearTimeout(timeout); }
  assert.equal(subscriptions, 0, 'closing the server must unsubscribe the Assistant');
  assert.equal(commandReply.raw.writableEnded, true);
  assert.doesNotThrow(() => lastUpdate({ id: 'late-update' }));
  assert.doesNotThrow(() => writeSseEvent(commandReply, 'stdout', { text: 'late output' }));
});
