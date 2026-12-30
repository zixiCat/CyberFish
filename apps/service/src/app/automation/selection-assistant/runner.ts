import type { ProviderIds } from '../../services/learning/responses';
import type { MemoryScene } from '../../../../../../shared/learning/lesson-preview.cjs';
import { randomUUID } from 'node:crypto';
import type { SelectionAssistantConfig } from './config';
import type { SelectionAssistantController, SelectionAssistantEntry } from './types';

interface RunnerDependencies {
  config: SelectionAssistantConfig;
  controller: SelectionAssistantController;
  generate: (inputText: string, onDelta: (text: string, scene?: MemoryScene) => void, signal: AbortSignal, ids: ProviderIds) => Promise<string>;
  appendOutput: (text: string) => Promise<void>;
  onError: (error: unknown) => void;
}

export const createSelectionAssistantRunner = ({
  config, controller, generate, appendOutput, onError,
}: RunnerDependencies) => {
  let active: { id: string; cancel: () => void } | undefined;

  const run = (inputText: string, id: string = randomUUID()) => {
    if (active) return null;
    const abortController = new AbortController();
    const { signal } = abortController;

    let entry: SelectionAssistantEntry = {
      id,
      createdAt: new Date().toISOString(),
      status: 'loading',
      inputText: inputText.trim(),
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
      publish({ status: 'cancelled', outputText: '', imageScene: undefined });
    } };
    active = task;
    publish({});

    const ids: ProviderIds = {};
    const completion = Promise.resolve().then(async () => {
      try {
        signal.throwIfAborted();
        if (!entry.inputText) throw new Error('Enter some text to start the assistant.');
        const outputText = await generate(entry.inputText, (text, imageScene) => {
          if (!signal.aborted) publish({ outputText: text, imageScene, status: 'streaming' });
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
        publish({ ...ids, status: 'error', outputText: '', imageScene: undefined, errorMessage: safeError.message });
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
