export interface WordParts {
  kind: 'morphology' | 'origin' | 'guide' | 'mnemonic';
  parts: { chunk: string; meaning: string }[];
  sense?: string;
  origin?: string;
  cue?: string;
}

export function readWordParts(value: unknown, headword: string, definition?: unknown): WordParts | null;

export type Mnemonic = WordParts | string | null;
export function readMnemonic(lesson: Record<string, unknown>): Mnemonic;
export function normalizeMnemonic(lesson: Record<string, unknown>): void;
export function displayMnemonic(lesson: {
  kind: string; mnemonic: Mnemonic; headword: string; scene?: string; simple: string; examples: string[];
}): { parts: WordParts['parts']; prefix: string; suffix: string; text: string } | null;
