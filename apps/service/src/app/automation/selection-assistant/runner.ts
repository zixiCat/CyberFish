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
  let active: { id: string; cancel: () => void } | undefined;

  const run = (inputText?: string, id: string = randomUUID()) => {
    if (active) return null;
    const abortController = new AbortController();
    const { signal } = abortController;

    let entry: SelectionAssistantEntry = {
      id,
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
    const task = { id, cancel: () => {
      if (active !== task || entry.status === 'complete' || entry.status === 'error') return;
      active = undefined;
      abortController.abort();
      publish({ status: 'cancelled', outputText: '' });
    } };
    active = task;
    publish({});

    const ids: ProviderIds = {};
    const completion = Promise.resolve().then(async () => {
      try {
        signal.throwIfAborted();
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
        if (signal.aborted) return;
        const safeError = error instanceof Error && !(config.apiKey && error.message.includes(config.apiKey))
          ? error : new Error('The selection assistant could not generate a response.');
        onError(safeError);
        publish({ ...ids, status: 'error', outputText: '', errorMessage: safeError.message });
      } finally {
        // A stopped provider may settle after the next request starts.
        if (active === task) active = undefined;
      }
    });

    return { entry, completion, cancel: task.cancel };
  };

  return Object.assign(run, {
    cancel(id: string) {
      if (active?.id === id) active.cancel();
    },
  });
};
