import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { Type } from '@sinclair/typebox';
import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox';
import type { FastifyInstance } from 'fastify';
// eslint-disable-next-line @nx/enforce-module-boundaries
import { loopingGif } from '../../../../../shared/learning/gif-loop.cjs';
import { readMemoryScene, sameMemoryScene } from '../../../../../shared/learning/lesson-preview.cjs';
import { readSelectionAssistantConfig } from '../automation/selection-assistant/config';
import { closeSseStream, openSseStream, writeSseEvent } from '../services/commands/sse';
import { isLocalRequest } from '../services/local-request';
import { imageDefaults, readLearningImageOptions } from '../services/learning/image-options';
import { parseLearningResult } from '../services/learning/learning-result';
import { generateMemoryGif } from '../services/learning/image-provider';
import { createLearningImageJobs } from '../services/learning/image-jobs';

export default async function (fastify: FastifyInstance) {
  const routes = fastify.withTypeProvider<TypeBoxTypeProvider>();
  const config = readSelectionAssistantConfig();
  let options: ReturnType<typeof readLearningImageOptions> | undefined;
  let settingsError = '';
  try { options = readLearningImageOptions(); }
  catch (error) { settingsError = (error as Error).message; }
  const token = randomBytes(32).toString('hex');
  const jobs = createLearningImageJobs(path.resolve(process.env.SCRIPTS_ROOT || '.', 'tmp/learning-gifs'),
    (settings, result, signal, ids) => generateMemoryGif(config, settings, result, signal, ids));
  const local = async (request: import('fastify').FastifyRequest, reply: import('fastify').FastifyReply) => {
    if (!isLocalRequest(request)) return reply.code(403).send({ message: 'Memory GIFs are available only inside the local app.' });
  };
  routes.get('/learn/images/capabilities', {
    onRequest: local,
    schema: { querystring: Type.Object({ retry: Type.Optional(Type.Literal('1')) }), response: { 200: Type.Object({ available: Type.Boolean(), message: Type.String(), model: Type.String(), writeToken: Type.String() }) } },
  }, async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    if (!options) return { available: false, message: settingsError, model: process.env.LEARN_IMAGE_MODEL || imageDefaults.LEARN_IMAGE_MODEL, writeToken: token };
    // Avoid a serial model-list request before the cache lookup or generation.
    // The generation response verifies actual GIF entitlement.
    return { available: options.enabled && !!config.apiKey,
      message: !options.enabled ? 'Memory GIFs are switched off in Settings.' : !config.apiKey
        ? 'Set up the shared API connection in Settings.' : 'GIF access is checked when generating.',
      model: options.model, writeToken: token };
  });
  routes.post('/learn/images/run', {
    onRequest: local, bodyLimit: 4096,
    schema: { body: Type.Object({ entryId: Type.String({ maxLength: 128 }), retry: Type.Optional(Type.Boolean()) }, { additionalProperties: false }), response: { 200: Type.String() } },
  }, async (request, reply) => {
    if (request.headers['x-cyberfish-learning-token'] !== token) return reply.forbidden('Reload Learn before generating a memory GIF.');
    if (!options) return reply.serviceUnavailable(settingsError);
    if (!options.enabled || !config.apiKey) return reply.serviceUnavailable('Memory GIFs need an enabled image model and a configured API connection in Settings.');
    const entry = fastify.selectionAssistant.getSnapshot().entry;
    if (!entry || entry.id !== request.body.entryId || !['streaming', 'complete'].includes(entry.status)) return reply.conflict('This learning result has changed. Use the current result.');
    let result;
    try { result = entry.status === 'streaming' ? readMemoryScene(entry.imageScene, [config.apiKey]) : parseLearningResult(entry.outputText, entry.inputText); }
    catch { return reply.badRequest('Run Learn again to create a structured learning result.'); }
    if (!result || (result.kind !== 'word' && result.kind !== 'phrase')) return reply.badRequest('Memory GIFs need a complete word or phrase meaning and scene.');
    let job;
    try { job = jobs.start(options, result, config.baseUrl, request.body.retry); }
    catch (error) { return reply.tooManyRequests((error as Error).message); }
    if (entry.status === 'streaming') {
      const unsubscribe = fastify.selectionAssistant.subscribe(next => {
        if (next.id !== entry.id || !['streaming', 'complete'].includes(next.status) || !sameMemoryScene(result, next.imageScene)) job.cancel();
      });
      void job.completion.finally(unsubscribe);
    }
    openSseStream(reply);
    writeSseEvent(reply, 'state', job.state.phase === 'complete'
      ? { ...job.state, cacheHit: true, totalMs: 0, providerRoundTripMs: undefined } : job.state);
    const heartbeat = setInterval(() => { if (!reply.raw.destroyed) reply.raw.write(': generating\n\n'); }, 15_000);
    reply.raw.once('close', () => clearInterval(heartbeat));
    try {
      if (job.state.phase === 'loading') { await job.completion; writeSseEvent(reply, 'state', job.state); }
      writeSseEvent(reply, 'done', {});
    } finally { clearInterval(heartbeat); closeSseStream(reply); }
  });
  routes.get('/learn/images/:key', {
    onRequest: local,
    schema: { params: Type.Object({ key: Type.String({ pattern: '^[a-f0-9]{64}(?:\\.preview)?\\.gif$' }) }), response: { 200: Type.Unsafe<Uint8Array>({ type: 'string', format: 'binary' }) } },
  }, async (request, reply) => {
    const preview = request.params.key.endsWith('.preview.gif');
    const bytes = await jobs.read(request.params.key.slice(0, 64), preview);
    if (!bytes) return reply.notFound('Memory GIF is unavailable. Generate it again.');
    reply.type('image/gif').header('Cache-Control', 'private, max-age=86400').header('X-Content-Type-Options', 'nosniff');
    return preview ? bytes : loopingGif(bytes);
  });
  fastify.addHook('onClose', jobs.close);
}
