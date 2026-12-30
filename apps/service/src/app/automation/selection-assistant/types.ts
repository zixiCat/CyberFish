import type { ProviderIds } from '../../services/learning/responses';
import type { MemoryScene } from '../../../../../../shared/learning/lesson-preview.cjs';

export type SelectionAssistantEntry = ProviderIds & {
  id: string;
  createdAt: string;
  status: 'loading' | 'streaming' | 'complete' | 'error' | 'cancelled';
  inputText: string;
  outputText: string;
  imageScene?: MemoryScene;
  errorMessage?: string;
  model: string;
  promptFilePath: string;
};

export type SelectionAssistantSnapshot = {
  entry: SelectionAssistantEntry | null;
};

export type SelectionAssistantListener = (entry: SelectionAssistantEntry) => void;

export type SelectionAssistantController = {
  getSnapshot: () => SelectionAssistantSnapshot;
  publish: (entry: SelectionAssistantEntry) => void;
  subscribe: (listener: SelectionAssistantListener) => () => void;
};
