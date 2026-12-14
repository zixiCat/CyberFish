export interface WordParts {
  kind: 'morphology' | 'origin' | 'mnemonic';
  parts: { chunk: string; meaning: string }[];
}

export function readWordParts(value: unknown, headword: string): WordParts | null {
  if (!value || typeof value !== 'object') return null;
  const candidate = value as WordParts;
  if (!['morphology', 'origin', 'mnemonic'].includes(candidate.kind)
    || !Array.isArray(candidate.parts) || candidate.parts.length < 2 || candidate.parts.length > 6) return null;
  if (!candidate.parts.every(part => part && typeof part.chunk === 'string'
    && part.chunk.length <= 24 && /^-?[a-z]+-?$/i.test(part.chunk)
    && typeof part.meaning === 'string' && part.meaning.trim().length > 0 && part.meaning.length <= 60
    && part.meaning.trim().split(/\s+/).length <= 8)) return null;
  const spelling = candidate.parts.map(part => part.chunk.replace(/-/g, '')).join('').toLowerCase();
  return spelling === headword.trim().toLowerCase().replace(/-/g, '') ? candidate : null;
}
