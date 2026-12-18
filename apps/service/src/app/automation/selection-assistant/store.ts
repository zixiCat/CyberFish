import type {
  SelectionAssistantController,
  SelectionAssistantEntry,
  SelectionAssistantListener,
  SelectionAssistantSnapshot,
} from './types';

export const createSelectionAssistantController = (
  initialEntry: SelectionAssistantEntry | null = null
): SelectionAssistantController => {
  const listeners = new Set<SelectionAssistantListener>();
  let entry = initialEntry;

  return {
    getSnapshot: (): SelectionAssistantSnapshot => ({
      entry,
    }),
    publish: (nextEntry) => {
      entry = nextEntry;
      for (const listener of listeners) {
        listener(nextEntry);
      }
    },
    subscribe: (listener) => {
      listeners.add(listener);

      return () => {
        listeners.delete(listener);
      };
    },
  };
};