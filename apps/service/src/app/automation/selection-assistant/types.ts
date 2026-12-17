import type { ProviderIds } from '../../services/learning/responses';

export type SelectionAssistantEntry = ProviderIds & {
  id: string;
  createdAt: string;
  status: 'loading' | 'streaming' | 'complete' | 'error' | 'cancelled';
  shortcut: string;
  inputText: string;
  outputText: string;
  errorMessage?: string;
  model: string;
  promptFilePath: string;
};

export type SelectionAssistantSnapshot = {
  entry: SelectionAssistantEntry | null;
  shortcut: string;
};

export type SelectionAssistantListener = (entry: SelectionAssistantEntry) => void;

export type SelectionAssistantController = {
  getSnapshot: () => SelectionAssistantSnapshot;
  publish: (entry: SelectionAssistantEntry) => void;
  subscribe: (listener: SelectionAssistantListener) => () => void;
};