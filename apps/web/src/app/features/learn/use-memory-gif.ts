import { useEffect, useRef } from 'react';
import { useSetState } from 'react-use';
import { SSE, type SSEvent } from 'sse.js';
import { apiBaseUrl } from '../../api-base-url';

interface MemoryGifState {
  phase: 'loading' | 'complete' | 'error'; message: string;
  url?: string; previewUrl?: string; frames?: number; width?: number; height?: number; durationMs?: number;
}
const mediaUrl = (value: unknown) => typeof value === 'string' && /^\/learn\/images\/[a-f0-9]{64}(?:\.preview)?\.gif$/.test(value)
  ? `${apiBaseUrl}${value}` : undefined;

export function useMemoryGif(entryId: string) {
  const [state, setState] = useSetState<MemoryGifState>({ phase: 'loading', message: 'Preparing a memory GIF…' });
  const [{ attempt }, setAttempt] = useSetState({ attempt: 0 });
  const version = useRef(0);
  useEffect(() => {
    const current = ++version.current;
    const controller = new AbortController();
    let source: SSE | undefined;
    let settled = false;
    const publish = (next: MemoryGifState) => { if (current === version.current && !controller.signal.aborted) setState(next); };
    setState({ phase: 'loading', message: 'Preparing a memory GIF…', url: undefined, previewUrl: undefined });
    void (async () => {
      try {
        const response = await fetch(`${apiBaseUrl}/learn/images/capabilities${attempt ? '?retry=1' : ''}`, { signal: controller.signal, cache: 'no-store' });
        if (!response.ok) throw new Error('Could not check image model access. Retry when the service is ready.');
        const access = await response.json();
        if (controller.signal.aborted || current !== version.current) return;
        if (!access.available) { publish({ phase: 'error', message: access.message || 'The image model is not ready. Check Settings.' }); return; }
        if (typeof access.writeToken !== 'string') throw new Error('Reload Learning to reconnect to memory GIFs.');
        source = new SSE(`${apiBaseUrl}/learn/images/run`, {
          method: 'POST', start: false, headers: { 'Content-Type': 'application/json', 'X-CyberFish-Learning-Token': access.writeToken },
          payload: JSON.stringify({ entryId, retry: attempt > 0 }),
        });
        source.addEventListener('state', (event: SSEvent) => {
          if (current !== version.current || controller.signal.aborted) return;
          try {
            const next = JSON.parse(String(event.data));
            if (!['loading', 'complete', 'error'].includes(next.phase) || typeof next.message !== 'string') throw new Error();
            const url = mediaUrl(next.url), previewUrl = mediaUrl(next.previewUrl);
            if (next.phase === 'complete' && (!url || !previewUrl || next.frames < 2)) throw new Error();
            settled = next.phase !== 'loading';
            // Bypass older day-long browser cache entries with finite loop counts.
            publish({ ...next, url: url && url + '?loop=0', previewUrl });
          } catch { settled = true; publish({ phase: 'error', message: 'The service returned an invalid animation result.' }); source?.close(); }
        });
        source.addEventListener('error', () => {
          if (!settled) publish({ phase: 'error', message: 'Memory GIF generation was interrupted. Retry to reconnect to the same job.' });
          settled = true; source?.close();
        });
        source.addEventListener('done', () => { if (!settled) publish({ phase: 'error', message: 'No memory GIF was returned. Try again.' }); source?.close(); });
        source.stream();
      } catch (error) { if (!controller.signal.aborted) publish({ phase: 'error', message: (error as Error).message }); }
    })();
    return () => { version.current++; controller.abort(); source?.close(); };
  }, [entryId, attempt, setState]);
  return { ...state, retry: () => setAttempt({ attempt: attempt + 1 }) };
}
