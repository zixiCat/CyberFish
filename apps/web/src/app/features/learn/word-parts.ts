export interface WordParts {
  kind: 'morphology' | 'origin' | 'mnemonic';
  parts: { chunk: string; meaning: string }[];
  origin?: string;
}

// Keep reviewed entries aligned with the service (covered by contract tests).
// Sources: Merriam-Webster reinforce/monopoly; Dictionary.com approval; Etymonline approve.
const reviewed: Record<string, WordParts> = {
  reinforce: { kind: 'origin', parts: [{ chunk: 're-', meaning: 'again' }, { chunk: 'inforce', meaning: 'strengthen; older enforce' }] },
  monopoly: { kind: 'origin', parts: [{ chunk: 'mono-', meaning: 'one' }, { chunk: '-poly', meaning: 'selling; Greek pōlein' }] },
  approval: { kind: 'morphology', parts: [{ chunk: 'approv-', meaning: 'approve; accept as good' }, { chunk: '-al', meaning: 'act or result' }],
    origin: 'Approve comes through French from Latin approbare: ad- (to) + probare (test or prove). Approval adds -al, dropping the final e.' },
};

export function readWordParts(value: unknown, headword: string): WordParts | null {
  const key = headword.trim().toLowerCase();
  if (Object.prototype.hasOwnProperty.call(reviewed, key)) return { ...reviewed[key], parts: reviewed[key].parts.map(part => ({ ...part })) };
  if (!value || typeof value !== 'object') return null;
  const candidate = value as WordParts;
  if (!['morphology', 'origin', 'mnemonic'].includes(candidate.kind)
    || !Array.isArray(candidate.parts) || candidate.parts.length < 2 || candidate.parts.length > 6) return null;
  if (!candidate.parts.every(part => part && typeof part.chunk === 'string'
    && part.chunk.length <= 24 && /^-?[a-z]+-?$/i.test(part.chunk)
    && typeof part.meaning === 'string' && part.meaning.trim().length > 0 && part.meaning.length <= 60
    && part.meaning.trim().split(/\s+/).length <= 8)) return null;
  if (candidate.origin !== undefined && (typeof candidate.origin !== 'string' || !candidate.origin.trim() || candidate.origin.length > 240)) return null;
  const spelling = candidate.parts.map(part => part.chunk.replace(/-/g, '')).join('').toLowerCase();
  return spelling === headword.trim().toLowerCase().replace(/-/g, '') ? candidate : null;
}
