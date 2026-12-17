import type { ProviderIds } from '../../services/learning/responses';
import { randomUUID } from 'node:crypto';
import type { SelectionAssistantConfig } from './config';
import type { SelectionAssistantController, SelectionAssistantEntry } from './types';

interface RunnerDependencies {
  config: SelectionAssistantConfig;
  controller: SelectionAssistantController;
  readSelectedText: () => Promise<string>;
  generate: (inputText: string, onDelta: (text: string) => void, signal: AbortSignal, ids: ProviderIds) => Promise<string>;
  appendOutput: (text: string) => Promise<void>;
  onError: (error: unknown) => void;
}

// Both entry points share the same lock, result lifecycle and output logging.
export const createSelectionAssistantRunner = ({
  config, controller, readSelectedText, generate, appendOutput, onError,
}: RunnerDependencies) => {
  let isRunning = false;

  return (inputText?: string) => {
    if (isRunning) return null;
    isRunning = true;
    const abortController = new AbortController();
    const { signal } = abortController;

    let entry: SelectionAssistantEntry = {
      id: randomUUID(),
      createdAt: new Date().toISOString(),
      status: 'loading',
      shortcut: controller.getSnapshot().shortcut,
      inputText: inputText?.trim() ?? '',
      outputText: '',
      model: config.model,
      promptFilePath: config.promptFilePath,
    };
    const publish = (update: Partial<SelectionAssistantEntry>) => {
      entry = { ...entry, ...update };
      controller.publish(entry);
    };
    publish({});

    const ids: ProviderIds = {};
    const completion = Promise.resolve().then(async () => {
      try {
        entry = { ...entry, inputText: inputText === undefined ? (await readSelectedText()).trim() : entry.inputText };
        if (!entry.inputText) {
          throw new Error(inputText === undefined ? 'No selected text was captured.' : 'Enter some text to start the assistant.');
        }
        signal.throwIfAborted();
        const outputText = await generate(entry.inputText, (text) => {
          if (!signal.aborted) publish({ outputText: text, status: 'streaming' });
        }, signal, ids);
        signal.throwIfAborted();
        publish({ ...ids, outputText, status: 'complete' });
        try {
          await appendOutput(outputText);
        } catch (error) {
          onError(error);
        }
      } catch (error) {
        const safeError = error instanceof Error && !(config.apiKey && error.message.includes(config.apiKey))
          ? error : new Error('The selection assistant could not generate a response.');
        if (!signal.aborted) onError(safeError);
        publish({
          ...ids, status: 'error', outputText: '',
          errorMessage: signal.aborted ? 'Learning cancelled.' : safeError.message,
        });
      } finally {
        isRunning = false;
      }
    });

    return { entry, completion, cancel: () => abortController.abort() };
  };
};
