import { readPartsOfSpeech, normalizeMnemonic, type Mnemonic } from './word-parts';
import { readVerbForms, type VerbForms } from '../../../../../../shared/learning/verb-forms.cjs';

export interface LearningResult {
  kind: 'word' | 'phrase' | 'sentence' | 'interpretation'; headword: string;
  partsOfSpeech: string[];
  verbForms?: VerbForms | null;
  ipa: string | null; correction: string | null; suggestion: string; casual: string;
  similar: string[]; simple: string; explanation: string; mnemonic: Mnemonic;
  examples: string[]; contrast?: string; scene: string;
  remember?: string[] | null;
  chinese: { meaning: string; explanation: string };
}
export type LessonPreview = Omit<LearningResult, 'chinese' | 'scene'>;

function readRows(output: string, preview: boolean) {
  const result = JSON.parse(output);
  if (!['word', 'phrase', 'sentence', 'interpretation'].includes(result.kind)) return null;
  if (!['headword', 'suggestion', 'casual', 'simple', 'explanation'].every(key =>
    typeof result[key] === 'string' && (preview || result[key].trim()))) return null;
  if (!result.headword.trim()) return null;
  if (!['ipa', 'correction'].every(key => result[key] === null || typeof result[key] === 'string')) return null;
  result.partsOfSpeech = readPartsOfSpeech(result.kind, result.partsOfSpeech);
  result.verbForms = readVerbForms(result.kind, result.partsOfSpeech, result.verbForms);
  if (!preview || result.mnemonic || result.wordParts || result.etymology) normalizeMnemonic(result);
  else result.mnemonic = null;
  if (result.kind !== 'word' && result.kind !== 'phrase') result.examples = [];
  if (!['similar', 'examples'].every(key => Array.isArray(result[key]) &&
    result[key].every((value: unknown) => typeof value === 'string'))) return null;
  const english = { ...result };
  delete english.chinese;
  return /\p{Script=Han}/u.test(JSON.stringify(english)) ? null : result;
}

export function readLessonPreview(output: string): LessonPreview | null {
  try {
    const result = readRows(output, true);
    return result && !('chinese' in result) ? result : null;
  } catch { return null; }
}

export function readLearningResult(output: string): LearningResult | null {
  try {
    const result = readRows(output, false);
    if (!result || typeof result.scene !== 'string' || !result.scene.trim()) return null;
    if (typeof result.chinese?.meaning !== 'string' || typeof result.chinese?.explanation !== 'string') return null;
    return result;
  } catch { return null; }
}
