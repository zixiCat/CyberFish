import { useEffect, useRef } from 'react';
import { useSetState } from 'react-use';
import { SSE, type SSEvent } from 'sse.js';
import { apiBaseUrl } from '../../api-base-url';
import { petEvents, type PetActivityResult } from '../pet/pet-activity';
import type {
  SelectionAssistantEntry,
  SelectionAssistantFeedState,
  SelectionAssistantSnapshot,
} from './types';

const parseSseData = <T,>(event: SSEvent): T => JSON.parse(String(event.data)) as T;

const parseSseErrorMessage = (event: SSEvent, fallbackMessage: string): string => {
  if (!event.data) {
    return fallbackMessage;
  }

  try {
    const payload = JSON.parse(String(event.data)) as { message?: unknown };
    return typeof payload.message === 'string' && payload.message ? payload.message : fallbackMessage;
  } catch {
    return fallbackMessage;
  }
};

const initialState: SelectionAssistantFeedState = {
  connectionError: '',
  entry: null,
  isConnected: false,
  shortcut: '',
};

export const useSelectionAssistantFeed = (onEntry: () => void) => {
  const sourceRef = useRef<SSE | null>(null);
  const onEntryRef = useRef(onEntry);
  const submissionRef = useRef<SSE | null>(null);
  const [{ isSubmitting, submissionError }, setSubmission] = useSetState({ isSubmitting: false, submissionError: '' });
  const [state, setState] = useSetState<SelectionAssistantFeedState>(initialState);

  onEntryRef.current = onEntry;

  useEffect(() => {
    const source = new SSE(`${apiBaseUrl}/selection-assistant/stream`, { autoReconnect: true, start: false });
    sourceRef.current = source;
    let activity: { entryId: string; id: number } | null = null;
    const finishedEntries = new Set<string>();
    const rememberFinished = (entryId: string) => {
      finishedEntries.add(entryId);
      const oldest = finishedEntries.values().next().value;
      if (finishedEntries.size > 256 && oldest !== undefined) finishedEntries.delete(oldest);
    };
    const finishActivity = (result: PetActivityResult) => {
      if (activity) petEvents.finish('assistant', activity.id, result);
      activity = null;
    };
    const syncActivity = (entry: SelectionAssistantEntry | null, snapshot = false) => {
      if (!entry) {
        if (activity) rememberFinished(activity.entryId);
        finishActivity('cancelled');
        return;
      }
      if (finishedEntries.has(entry.id)) return;
      const terminal = entry.status === 'complete' || entry.status === 'error';
      if (!terminal) {
        if (activity?.entryId !== entry.id) {
          if (activity) rememberFinished(activity.entryId);
          finishActivity('cancelled');
          activity = { entryId: entry.id, id: petEvents.start('assistant', 'thinking') };
        }
      } else {
        if (activity && activity.entryId !== entry.id && !snapshot) return;
        const result = entry.status === 'complete' ? 'success' : 'error';
        if (activity?.entryId === entry.id) {
          // Snapshots restore current state without replaying a historical result.
          finishActivity(snapshot ? 'cancelled' : result);
        } else {
          if (activity) rememberFinished(activity.entryId);
          finishActivity('cancelled');
          if (!snapshot) petEvents.react(result === 'success' ? 'happy' : 'sad');
        }
        rememberFinished(entry.id);
      }
    };

    source.addEventListener('snapshot', (event: SSEvent) => {
      if (sourceRef.current !== source) return;
      const snapshot = parseSseData<SelectionAssistantSnapshot>(event);
      syncActivity(snapshot.entry, true);

      setState({
        connectionError: '',
        entry: snapshot.entry,
        isConnected: true,
        shortcut: snapshot.shortcut,
      });
    });

    source.addEventListener('entry', (event: SSEvent) => {
      if (sourceRef.current !== source) return;
      const { entry } = parseSseData<{ entry: SelectionAssistantEntry }>(event);
      if (finishedEntries.has(entry.id)) return;
      syncActivity(entry);

      setState({
        connectionError: '',
        entry,
        isConnected: true,
      });
      if (entry.status === 'loading') onEntryRef.current();
    });

    source.addEventListener('error', (event: SSEvent) => {
      if (sourceRef.current !== source) return;
      finishActivity('error');
      const fallbackMessage = 'Unable to connect to the selection assistant stream.';
      const message = parseSseErrorMessage(event, fallbackMessage);

      setState({
        connectionError: message || fallbackMessage,
        isConnected: false,
      });
    });

    source.stream();

    return () => {
      sourceRef.current = null;
      source.close();
      finishActivity('cancelled');
      const submission = submissionRef.current;
      submissionRef.current = null;
      submission?.close();
    };
  }, [setState]);

  const submitText = (text: string) => {
    const inputText = text.trim();
    if (!inputText || submissionRef.current || state.entry?.status === 'loading' || state.entry?.status === 'streaming') return false;
    setState({ entry: null });
    setSubmission({ isSubmitting: true, submissionError: '' });
    const source = new SSE(`${apiBaseUrl}/selection-assistant/run`, {
      method: 'POST', start: false,
      headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
      payload: JSON.stringify({ inputText }),
    });
    submissionRef.current = source;
    const finish = () => {
      if (submissionRef.current !== source) return;
      submissionRef.current = null;
      source.close();
      setSubmission({ isSubmitting: false });
    };
    // Results use the shared feed so hotkey and manual updates stay in one ordered stream.
    source.addEventListener('done', finish);
    source.addEventListener('error', (event: SSEvent) => {
      if (submissionRef.current !== source) return;
      petEvents.react('sad');
      setSubmission({ submissionError: parseSseErrorMessage(event, 'Unable to submit text. Check your connection and try again.') });
      finish();
    });
    source.addEventListener('readystatechange', () => {
      if (source.readyState === SSE.CLOSED && submissionRef.current === source) {
        petEvents.react('sad');
        setSubmission({ submissionError: 'The submission connection closed. Check the result below before retrying.' });
        finish();
      }
    });
    source.stream();
    return true;
  };

  return {
    connectionError: state.connectionError,
    entry: state.entry,
    isConnected: state.isConnected,
    shortcut: state.shortcut,
    submitText,
    isSubmitting,
    submissionError,
  };
};
