import { Type, type Static } from '@sinclair/typebox';
export { readWordParts } from '../../../../../../shared/learning/word-parts.cjs';

export const wordPartsSchema = Type.Object({
  kind: Type.Union([Type.Literal('morphology'), Type.Literal('origin'), Type.Literal('guide'), Type.Literal('mnemonic')]),
  parts: Type.Array(Type.Object({
    chunk: Type.String({ minLength: 1, maxLength: 24, pattern: '^-?[A-Za-z]+-?$' }),
    meaning: Type.String({ minLength: 1, maxLength: 60 }),
  }, { additionalProperties: false }), { minItems: 2, maxItems: 6 }),
  sense: Type.Optional(Type.String({ minLength: 1, maxLength: 100 })),
  origin: Type.Optional(Type.String({ minLength: 1, maxLength: 240 })),
}, { additionalProperties: false });
export type WordParts = Static<typeof wordPartsSchema>;
