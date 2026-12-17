import { FastifyInstance } from 'fastify';
import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox';
import { Type } from '@sinclair/typebox';
import { closeSseStream, openSseStream, writeSseEvent } from '../services/commands';

export default async function (fastify: FastifyInstance) {
  const routes = fastify.withTypeProvider<TypeBoxTypeProvider>();
  const entryId = Type.String({ format: 'uuid' });
  routes.post('/selection-assistant/stop', {
    schema: { body: Type.Object({ id: entryId }), response: { 200: Type.String() } },
  }, async (request, reply) => {
    fastify.selectionAssistant.run.cancel(request.body.id);
    openSseStream(reply);
    writeSseEvent(reply, 'done', {});
    closeSseStream(reply);
  });

  routes.post('/selection-assistant/run', {
    schema: {
      body: Type.Object({ id: Type.Optional(entryId), inputText: Type.String({ minLength: 1 }) }),
      response: { 200: Type.String() },
    },
  }, async (request, reply) => {
    const inputText = request.body.inputText.trim();
    if (!inputText) return reply.badRequest('Enter some text to start the assistant.');
    const task = fastify.selectionAssistant.run(inputText, request.body.id);
    if (!task) return reply.conflict('The selection assistant is busy. Wait for the current response.');

    openSseStream(reply);
    writeSseEvent(reply, 'entry', { entry: task.entry });
    const unsubscribe = fastify.selectionAssistant.subscribe((entry) => {
      if (entry.id === task.entry.id && !reply.raw.destroyed) {
        writeSseEvent(reply, 'entry', { entry });
      }
    });
    reply.raw.once('close', () => {
      unsubscribe();
      if (!reply.raw.writableEnded) task.cancel();
    });
    try {
      await task.completion;
      if (!reply.raw.destroyed) writeSseEvent(reply, 'done', {});
    } finally {
      unsubscribe();
      closeSseStream(reply);
    }
  });

  fastify.get(
    '/selection-assistant/stream',
    { schema: { response: { 200: Type.String() } } },
    async (_request, reply) => {
      openSseStream(reply);
      writeSseEvent(reply, 'snapshot', fastify.selectionAssistant.getSnapshot());

      const unsubscribe = fastify.selectionAssistant.subscribe((entry) => {
        writeSseEvent(reply, 'entry', { entry });
      });

      reply.raw.on('close', () => {
        unsubscribe();
        closeSseStream(reply);
      });
    }
  );
}
