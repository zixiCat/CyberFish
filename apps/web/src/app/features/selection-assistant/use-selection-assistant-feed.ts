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
  const submittedId = useRef<string | undefined>(undefined);
  const cancelled = useRef(new Set<string>());
  const clearActivity = useRef<() => void>(() => undefined);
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
    clearActivity.current = () => finishActivity('cancelled');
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
      if (snapshot.entry && (snapshot.entry.status === 'cancelled' || cancelled.current.has(snapshot.entry.id))) {
        snapshot.entry = null;
      }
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
      if (cancelled.current.has(entry.id) || finishedEntries.has(entry.id)) return;
      if (entry.status === 'cancelled') {
        rememberFinished(entry.id);
        if (activity?.entryId === entry.id) finishActivity('cancelled');
        setState(prev => prev.entry?.id === entry.id ? { entry: null } : {});
        return;
      }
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
    // Know the ID even if Stop is pressed before the first shared feed event.
    submittedId.current = globalThis.crypto?.randomUUID?.();
    const source = new SSE(`${apiBaseUrl}/selection-assistant/run`, {
      method: 'POST', start: false,
      headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
      payload: JSON.stringify({ inputText, id: submittedId.current }),
    });
    submissionRef.current = source;
    const finish = () => {
      if (submissionRef.current !== source) return;
      submissionRef.current = null;
      submittedId.current = undefined;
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

  const stop = () => {
    const submission = submissionRef.current;
    const id = submittedId.current ?? state.entry?.id;
    if (!submission && !id) return;
    if (id) {
      const ignored = cancelled.current;
      ignored.add(id);
      const oldest = ignored.values().next().value;
      if (ignored.size > 256 && oldest) ignored.delete(oldest);
    }
    submissionRef.current = null;
    submittedId.current = undefined;
    clearActivity.current();
    setSubmission({ isSubmitting: false, submissionError: '' });
    setState({ entry: null });
    // Closing a manual POST aborts its provider. Global selection requests
    // have no local POST, so cancel the exact job observed on the shared feed.
    if (submission) submission.close();
    else if (id) {
      const request = new SSE(`${apiBaseUrl}/selection-assistant/stop`, {
        method: 'POST', start: false, headers: { 'Content-Type': 'application/json' },
        payload: JSON.stringify({ id }),
      });
      request.addEventListener('done', () => request.close());
      request.addEventListener('error', () => {
        request.close();
        cancelled.current.delete(id);
        if (!submissionRef.current) setSubmission({ submissionError: 'Could not stop Learning. Check the connection.' });
      });
      request.stream();
    }
  };

  return {
    stop,
    connectionError: state.connectionError,
    entry: state.entry,
    isConnected: state.isConnected,
    shortcut: state.shortcut,
    submitText,
    isSubmitting,
    submissionError,
  };
};
