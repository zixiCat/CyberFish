import { readRemember, readWordParts, type WordParts } from './word-parts';

export interface LearningResult {
  kind: 'word' | 'sentence' | 'interpretation'; headword: string;
  ipa: string | null; correction: string | null; suggestion: string; casual: string;
  similar: string[]; simple: string; explanation: string; wordParts: WordParts | null;
  mnemonic?: string; examples: string[]; contrast: string; scene: string;
  remember?: string[] | null;
  chinese: { meaning: string; explanation: string };
}
export function readLearningResult(output: string): LearningResult | null {
  try {
    const result = JSON.parse(output);
    if (!['word', 'sentence', 'interpretation'].includes(result.kind)) return null;
    if (!['headword', 'suggestion', 'casual', 'simple', 'explanation', 'contrast', 'scene'].every(key => typeof result[key] === 'string' && result[key].trim())) return null;
    if (!['ipa', 'correction'].every(key => result[key] === null || typeof result[key] === 'string')) return null;
    result.wordParts = result.kind === 'word' ? readWordParts(result.wordParts, result.headword) : null;
    if (!['similar', 'examples'].every(key => Array.isArray(result[key]) && result[key].every((value: unknown) => typeof value === 'string'))) return null;
    if (typeof result.chinese?.meaning !== 'string' || typeof result.chinese?.explanation !== 'string') return null;
    result.remember = readRemember(result.remember, result.headword, result.examples[0] || result.simple);
    const { chinese: _chinese, ...english } = result;
    return /\p{Script=Han}/u.test(JSON.stringify(english)) ? null : result;
  } catch { return null; }
}
