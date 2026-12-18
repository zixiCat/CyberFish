import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox';
import { Type } from '@sinclair/typebox';
import type { FastifyInstance } from 'fastify';
import { readSelectionSpeakerConfig } from '../automation/selection-speaker/config';

export default async function (fastify: FastifyInstance) {
  const routes = fastify.withTypeProvider<TypeBoxTypeProvider>();
  const selectionSpeakerShortcut = readSelectionSpeakerConfig().shortcut;

  routes.get('/shortcuts', {
    schema: {
      response: {
        200: Type.Object({
          selectionSpeakerShortcut: Type.String(),
        }, { additionalProperties: false }),
      },
    },
  }, async () => ({ selectionSpeakerShortcut }));
}
