export interface WordParts {
  kind: 'morphology' | 'origin' | 'guide' | 'mnemonic';
  parts: { chunk: string; meaning: string }[];
  sense?: string;
  origin?: string;
}

export function readWordParts(value: unknown, headword: string, definition?: unknown): WordParts | null;

export function displayWordParts(lesson: {
  kind: string; wordParts: WordParts | null; headword: string; scene?: string; simple: string; examples: string[];
}): WordParts | null;
