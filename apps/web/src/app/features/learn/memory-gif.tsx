import { Button } from 'antd';
import { RefreshCw } from 'lucide-react';
import { useReducedMotion } from 'motion/react';
import { useSetState } from 'react-use';
import { useEffect, useRef } from 'react';
import { useMemoryGif } from './use-memory-gif';

interface MemoryGifProps { entryId: string; word: string }
export function MemoryGif({ entryId, word }: MemoryGifProps) {
  const image = useMemoryGif(entryId);
  const figureRef = useRef<HTMLElement>(null);
  const initialReduced = Boolean(useReducedMotion());
  const [{ reduced, broken, seen, loadedUrl, finishedUrl }, setState] = useSetState({ reduced: initialReduced, broken: false, seen: false, loadedUrl: '', finishedUrl: '' });
  useEffect(() => {
    if (!figureRef.current) return;
    if (!window.IntersectionObserver) { setState({ seen: true }); return; }
    const observer = new window.IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) { setState({ seen: true }); observer.disconnect(); }
    }, { threshold: 0.25 });
    observer.observe(figureRef.current);
    return () => observer.disconnect();
  }, [setState]);
  useEffect(() => {
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setState({ reduced: preference.matches });
    update(); preference.addEventListener('change', update);
    return () => preference.removeEventListener('change', update);
  }, [setState]);
  // Brief playback needs no persistent moving-content control. Reduced motion is static immediately.
  useEffect(() => {
    if (image.phase !== 'complete' || !image.url || loadedUrl !== image.url || reduced || broken || finishedUrl === image.url) return;
    const duration = image.durationMs && image.durationMs > 0 ? Math.min(4000, image.durationMs * 2) : 4000;
    const timer = window.setTimeout(() => setState({ finishedUrl: image.url }), duration);
    return () => window.clearTimeout(timer);
  }, [image.phase, image.url, image.durationMs, loadedUrl, reduced, broken, finishedUrl, setState]);
  const paused = reduced || !seen || (!!image.url && finishedUrl === image.url);
  const failed = image.phase === 'error' || broken;
  return (
    <figure ref={figureRef} className="m-0 flex w-full max-w-65 flex-col gap-2.5 rounded-lg border border-(--app-border) p-2.5" aria-label={`Memory animation for ${word}`}>
      {image.phase === 'complete' && !broken ? <img className="block h-auto max-w-full self-start rounded" width={image.width} height={image.height}
        src={paused ? image.previewUrl : image.url} alt={`${paused ? 'First frame of memory animation' : 'Memory animation'} for ${word}`}
        onLoad={() => { if (!paused) setState({ loadedUrl: image.url }); }} onError={() => setState({ broken: true })} />
        : <div className={`flex ${image.phase === 'loading' ? 'aspect-square' : 'min-h-20'} items-center justify-center p-2.5 text-sm text-(--app-text-secondary)`} role="status">
          {broken ? 'The generated GIF could not be loaded.' : image.message}
        </div>}
      {failed && <Button size="small" icon={<RefreshCw size={14} />} onClick={() => { setState({ broken: false, loadedUrl: '', finishedUrl: '' }); image.retry(); }}>Retry memory GIF</Button>}
    </figure>
  );
}
