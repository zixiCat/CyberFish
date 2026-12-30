export interface SelectionAssistantEntry {
  id: string;
  createdAt: string;
  status: 'loading' | 'streaming' | 'complete' | 'error' | 'cancelled';
  inputText: string;
  outputText: string;
  imageScene?: { kind: 'word' | 'phrase'; headword: string; simple: string; scene: string };
  errorMessage?: string;
  model: string;
  promptFilePath: string;
}

export interface SelectionAssistantSnapshot {
  entry: SelectionAssistantEntry | null;
}

export interface SelectionAssistantFeedState {
  entry: SelectionAssistantEntry | null;
  isConnected: boolean;
  connectionError: string;
}
