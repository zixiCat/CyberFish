import { loopingGif } from '../../shared/learning/gif-loop.cjs';
import { gifRoute, renderWordImage } from './memory-image.mjs';
import { imageStore } from './image-store.mjs';
import Fastify from 'fastify';
import { Type } from '@sinclair/typebox';
import { timingSafeEqual } from 'node:crypto';
import { isAbsolute } from 'node:path';
import { PassThrough } from 'node:stream';
import { describe, settingsSchema, settingsStore } from './settings.mjs';
import { catalog, run, runSchema } from './operations.mjs';
import { learn } from './learning.mjs';
import { openAIBase, defaultTextModel, commandProvider } from './web-providers.mjs';

function provider(value) {
  if (!value) return null;
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) throw new Error();
  return url.href.replace(/\/+$/, '') + '/';
}

export async function createWebService(env, transport = fetch) {
  const { FISH_WEB_TOKEN: token, FISH_WEB_STORE_KEY: encryption, FISH_WEB_DATA: directory,
    FISH_WEB_COMMANDS: names, FISH_WEB_MODEL: model = defaultTextModel } = env;
  if (!/^[a-f0-9]{64}$/.test(token ?? '') || !/^[a-f0-9]{64}$/.test(encryption ?? '') || encryption === token ||
      !isAbsolute(directory || '') || !/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/.test(model ?? '')) throw new Error();
  const expected = Buffer.from('Bearer ' + token);
  const learning = provider(openAIBase);
  // A standalone server accepts only its operator-approved XGD destination.
  const commands = provider(commandProvider(env.FISH_WEB_COMMAND_BASE));
  catalog(names, commands, false);
  const store = await settingsStore(directory, Buffer.from(encryption, 'hex'), model, learning, commands);
  const app = Fastify({ logger: false, bodyLimit: 24576, ajv: { customOptions: {
    removeAdditional: false, coerceTypes: false, useDefaults: false,
  } } });
  const active = new Set();
  const deny = (reply, code, message) => reply.code(code).send({ message });
  app.decorateRequest('subject', '');
  app.addHook('onRequest', async (req, reply) => {
    reply.header('cache-control', 'no-store');
    const actual = Buffer.from(req.headers.authorization ?? '');
    const subject = req.headers['x-fish-subject'];
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected) ||
        typeof subject !== 'string' || !/^[a-f0-9]{64}$/.test(subject) || req.headers.origin) {
      return deny(reply, 401, 'Unauthorized.');
    }
    req.subject = subject;
    if (req.url.includes('?')) return deny(reply, 400, 'Unexpected arguments.');
  });
  app.setErrorHandler((error, req, reply) => error.statusCode >= 400 && error.statusCode < 500
    ? deny(reply, error.statusCode, 'Check the submitted fields.')
    : deny(reply, 503, 'Service unavailable.'));
  app.setNotFoundHandler((req, reply) => deny(reply, 404, 'Unknown operation.'));

  const available = settings => catalog(names, commands, settings.commandKey);
  app.get('/capabilities', async req => ({
    learning: !!(await store.read(req.subject)).learningKey, speech: false,
    message: '',
  }));
  const display = settings => ({ ...describe(settings), learningAvailable: true, commandsAvailable: !!commands });
  app.get('/settings', async req => display(await store.read(req.subject)));
  app.post('/settings', { schema: { body: settingsSchema } }, async (req, reply) => {
    const { learningKey, commandKey, clearLearning, clearCommand } = req.body;
    if ((learningKey && clearLearning) || (commandKey && (clearCommand || !commands)) ||
        (learningKey && learningKey === commandKey))
      return deny(reply, 400, 'Check provider availability and key selections.');
    const old = await store.read(req.subject);
    if ((learningKey && learningKey === old.commandKey) || (commandKey && commandKey === old.learningKey))
      return deny(reply, 400, 'Use separate provider keys.');
    const result = await store.update(req.subject, req.body);
    return result ? { ...result, learningAvailable: true, commandsAvailable: !!commands }
      : deny(reply, 409, 'Settings changed. Reload before saving.');
  });

  const stream = (req, reply, action) => {
    // One image may overlap its lesson; commands and duplicate text requests
    // retain their existing per-user exclusion.
    const slot = req.subject + (req.url === '/learn/images/run' ? ':image' : '');
    if (active.has(slot) || active.size >= 32) return deny(reply, 429, 'Please wait for the current task.');
    active.add(slot);
    const body = new PassThrough();
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(req.url === '/learn/images/run' ? 120000 : 60000)]);
    const emit = (event, payload) => {
      if (!body.destroyed) body.write('event: ' + event + '\ndata: ' + JSON.stringify(payload) + '\n\n');
    };
    body.once('close', () => controller.abort());
    const request = (base, path, key, payload) => transport(base + path, {
      method: 'POST', signal, redirect: 'error', headers: {
        authorization: 'Bearer ' + key, 'content-type': 'application/json',
      }, body: JSON.stringify(payload),
    });
    const heartbeat = setInterval(() => body.write(': working\n\n'), 15000);
    void (async () => {
      try { await action(emit, request, signal); }
      catch { emit('failure', { message: 'Operation failed. Check your configuration and retry.' }); }
      finally {
        clearInterval(heartbeat);
        active.delete(slot);
        controller.abort();
        emit('done', {});
        body.end();
      }
    })();
    return reply.type('text/event-stream; charset=utf-8').header('x-accel-buffering', 'no').send(body);
  };
  const safe = settings => output => {
    if ([token, encryption, settings.learningKey, settings.commandKey, learning, commands,
      learning && new URL(learning).origin, commands && new URL(commands).origin]
      .some(secret => secret && output.includes(secret.replace(/\/$/, '')))) throw new Error();
  };

  app.get('/commands/stream', async (req, reply) => {
    const list = available(await store.read(req.subject));
    return reply.type('text/event-stream').send('event: commands\ndata: ' + JSON.stringify({ commands: list }) +
      '\n\nevent: done\ndata: {}\n\n');
  });
  app.post('/commands/:name/run', { schema: { body: runSchema, params: Type.Object({
    name: Type.String({ pattern: '^[a-z0-9-]{1,80}$' }),
  }) } }, async (req, reply) => {
    const settings = await store.read(req.subject);
    const item = available(settings).find(x => x.name === req.params.name);
    if (!item) return deny(reply, 404, 'Command unavailable.');
    if (item.reason) return deny(reply, 409, item.reason);
    const { text } = req.body;
    if (item.input ? !text?.trim() : text !== undefined) return deny(reply, 400, 'Invalid command arguments.');
    return stream(req, reply, async (emit, request) => {
      emit('start', { name: item.name });
      const result = await run(item.name, text, { commands, key: settings.commandKey }, request);
      const output = typeof result === 'string' ? result : JSON.stringify(result, null, 2);
      safe(settings)(output);
      emit('stdout', { text: output });
      emit('exit', { code: 0 });
    });
  });
  app.post('/selection-assistant/run', { schema: { body: Type.Object({
    inputText: Type.String({ minLength: 1, maxLength: 4000 }),
  }, { additionalProperties: false }) } }, async (req, reply) => {
    const settings = await store.read(req.subject);
    if (!learning || !settings.learningKey) return deny(reply, 409, 'Open Settings to configure Learning.');
    const text = req.body.inputText.trim();
    if (!text) return deny(reply, 400, 'Enter text to learn.');
    return stream(req, reply, (emit, request) => learn(text, settings, learning, request, emit, safe(settings), req.subject));
  });
  app.post('/learn/images/run', async (req, reply) => {
    const settings = await store.read(req.subject);
    if (!settings.learningKey) return deny(reply, 409, 'Open Settings to configure Learning.');
    return stream(req, reply, async (emit, _, signal) => {
      const result = await renderWordImage({ user: req.subject, key: settings.learningKey, model: settings.model,
        settings: settings.images, ticket: req.body, store: imageStore(directory, req.subject), transport, signal });
      emit('image', result);
    });
  });
  app.get('/learn/images/:file', async (req, reply) => {
    const match = gifRoute.exec('/api' + req.url);
    const bytes = match && await imageStore(directory, req.subject).get(match[1], !!match[2]);
    if (!bytes) return deny(reply, 404, 'Image not found.');
    return reply.type('image/gif').header('x-content-type-options', 'nosniff').send(match[2] ? bytes : loopingGif(bytes));
  });
  return app;
}
