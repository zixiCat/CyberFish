import { Type, type Static } from '@sinclair/typebox';
import { Value } from '@sinclair/typebox/value';

export const wordPartsSchema = Type.Object({
  kind: Type.Union([Type.Literal('morphology'), Type.Literal('origin'), Type.Literal('mnemonic')]),
  parts: Type.Array(Type.Object({
    chunk: Type.String({ minLength: 1, maxLength: 24, pattern: '^-?[A-Za-z]+-?$' }),
    meaning: Type.String({ minLength: 1, maxLength: 60 }),
  }, { additionalProperties: false }), { minItems: 2, maxItems: 6 }),
  origin: Type.Optional(Type.String({ minLength: 1, maxLength: 240 })),
}, { additionalProperties: false });
export type WordParts = Static<typeof wordPartsSchema>;

// Reviewed 2026-12-13. These are spelling-aligned origin chunks, not invented syllables.
// https://www.merriam-webster.com/dictionary/reinforce (re- + inforce, older enforce)
// https://www.etymonline.com/word/reinforce (inforce: fortify, strengthen)
// https://www.merriam-webster.com/dictionary/monopoly (mono- + Greek polein, to sell)
const verified: Record<string, WordParts> = {
  reinforce: { kind: 'origin', parts: [
    { chunk: 're-', meaning: 'again' }, { chunk: 'inforce', meaning: 'strengthen; older enforce' },
  ] },
  monopoly: { kind: 'origin', parts: [
    { chunk: 'mono-', meaning: 'one' }, { chunk: '-poly', meaning: 'selling; Greek pōlein' },
  ] },
  // https://www.dictionary.com/browse/approval ; https://www.etymonline.com/word/approve
  approval: { kind: 'morphology', parts: [
    { chunk: 'approv-', meaning: 'approve; accept as good' }, { chunk: '-al', meaning: 'act or result' },
  ], origin: 'Approve comes through French from Latin approbare: ad- (to) + probare (test or prove). Approval adds -al, dropping the final e.' },
};

const connections: Record<string, string[]> = {
  approval: ['Approve → approval follows the same noun pattern as arrive → arrival: drop the final e, then add -al.', 'Connect approve with prove: approval means judging something acceptable or good.'],
  reinforce: ['Connect reinforce with force and reinforcement: extra support makes something stronger.'],
  monopoly: ['Mono- means one, as in monologue. A monopoly has one seller; this -poly comes from selling, not many.'],
};
export const rememberSchema = Type.Union([Type.Array(Type.String({ minLength: 1, maxLength: 200 }), { minItems: 1, maxItems: 2 }), Type.Null()]);
export function readRemember(value: unknown, headword: string, example: string): string[] {
  const key = headword.trim().toLowerCase();
  if (Object.hasOwn(connections, key)) return [...connections[key]];
  if (Array.isArray(value) && value.length > 0 && value.length <= 2
    && value.every(item => typeof item === 'string' && item.trim() && item.length <= 200)) return value;
  return [`Practice “${headword.slice(0, 48)}” with this usage: ${example}`.slice(0, 200)];
}

export function readWordParts(value: unknown, headword: string): WordParts | null {
  const key = headword.trim().toLowerCase();
  const known = Object.hasOwn(verified, key) ? verified[key] : undefined;
  if (known) return { ...known, parts: known.parts.map(part => ({ ...part })) };
  if (!Value.Check(wordPartsSchema, value)) return null;
  if (value.parts.some(part => !part.meaning.trim() || part.meaning.trim().split(/\s+/).length > 8)) return null;
  const spelling = value.parts.map(part => part.chunk.replace(/-/g, '')).join('').toLowerCase();
  return spelling === headword.trim().toLowerCase().replace(/-/g, '') ? value : null;
}
