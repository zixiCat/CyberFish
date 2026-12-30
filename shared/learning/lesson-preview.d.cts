export interface MemoryScene { kind: 'word' | 'phrase'; headword: string; simple: string; scene: string }
export function readMemoryScene(fields: unknown, secrets?: string[]): MemoryScene | undefined;
export function sameMemoryScene(a: unknown, b: unknown): boolean;
export function createLessonPreview(
  input: string, publish: (snapshot: string, scene?: MemoryScene) => void, secrets?: string[]
): (output: string) => void;
