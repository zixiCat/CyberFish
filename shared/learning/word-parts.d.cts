export interface WordParts {
  kind: 'morphology' | 'origin' | 'guide' | 'mnemonic';
  parts: { chunk: string; meaning: string }[];
  sense?: string;
  origin?: string;
}

export function readWordParts(value: unknown, headword: string): WordParts | null;
