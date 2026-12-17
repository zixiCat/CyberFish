import { Type, type Static } from '@sinclair/typebox';
export { normalizeMnemonic } from '../../../../../../shared/learning/word-parts.cjs';

const part = (maxLength: number) => Type.Object({
  chunk: Type.String({ minLength: 1, maxLength: 24, pattern: '^-?[A-Za-z]+-?$' }),
  meaning: Type.String({ minLength: 1, maxLength }),
}, { additionalProperties: false });
const details = {
  cue: Type.Optional(Type.String({ minLength: 1, maxLength: 500 })),
  sense: Type.Optional(Type.String({ minLength: 1, maxLength: 100 })),
  origin: Type.Optional(Type.String({ minLength: 1, maxLength: 240 })),
};
export const wordPartsSchema = Type.Union([
  Type.Object({
    kind: Type.Union([Type.Literal('morphology'), Type.Literal('origin'), Type.Literal('guide')]),
    parts: Type.Array(part(60), { minItems: 2, maxItems: 6 }), ...details,
  }, { additionalProperties: false }),
  Type.Object({
    kind: Type.Literal('mnemonic'),
    parts: Type.Union([Type.Tuple([part(100)]), Type.Array(part(60), { minItems: 2, maxItems: 6 })]),
    sense: details.sense, cue: details.cue,
  }, { additionalProperties: false }),
]);
export type WordParts = Static<typeof wordPartsSchema>;
