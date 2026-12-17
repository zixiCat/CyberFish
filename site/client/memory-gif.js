function MemoryGif({ ticket, word }) {
  const ref = React.useRef();
  const [state, set] = useSetState({ attempt: 0, phase: 'loading', seen: false, loaded: false, finished: false,
    message: 'Generating memory GIF…', reduced: window.matchMedia('(prefers-reduced-motion: reduce)').matches });
  React.useEffect(() => {
    let active = true;
    const stream = new SSE('/api/learn/images/run', {
      method: 'POST', start: false, headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
      payload: JSON.stringify(ticket),
    });
    const stop = () => { active = false; stream.close(); };
    function finish(result) {
      if (!active) return;
      stop();
      set(result);
    }
    const fail = () => finish({ phase: 'error', message: 'Could not load the memory GIF. Check the connection and try again.' });
    stream.addEventListener('image', e => {
      try {
        const result = JSON.parse(e.data);
        if (result.phase === 'complete' && !/^[a-f0-9]{64}$/.test(result.id)) return fail();
        finish(result);
      } catch { fail(); }
    });
    for (const event of ['done', 'failure', 'error']) stream.addEventListener(event, fail);
    queueMicrotask(() => { if (active) stream.stream(); });
    return stop;
  }, [ticket.signature, state.attempt]);
  React.useEffect(() => {
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => set({ reduced: motion.matches });
    motion.addEventListener('change', update);
    const observer = window.IntersectionObserver && new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) { set({ seen: true }); observer.disconnect(); }
    }, { threshold: 0.25 });
    if (observer) observer.observe(ref.current);
    else set({ seen: true });
    return () => { observer?.disconnect(); motion.removeEventListener('change', update); };
  }, []);
  const paused = state.reduced || !state.seen || state.finished;
  React.useEffect(() => {
    if (paused || !state.loaded || state.phase !== 'complete') return;
    const timer = setTimeout(() => set({ finished: true }), Math.min(4000, state.durationMs * 2 || 4000));
    return () => clearTimeout(timer);
  }, [paused, state.phase, state.loaded, state.durationMs]);
  return h('figure', { className: 'fish-gif', ref, 'aria-label': 'Memory animation for ' + word,
    'aria-busy': state.phase === 'loading', 'data-frames': state.frames, 'data-duration-ms': state.durationMs },
    state.phase === 'complete' ? h('img', {
      width: state.width, height: state.height,
      src: '/api/learn/images/' + state.id + (paused ? '.preview' : '') + '.gif',
      alt: (paused ? 'First frame of memory animation for ' : 'Memory animation for ') + word,
      onLoad: () => { if (!paused) set({ loaded: true }); },
      onError: () => set({ phase: 'error', message: 'The generated GIF could not be loaded.' }),
    }) : h('div', { role: 'status' }, state.message),
    state.phase === 'error' && h(Button, { size: 'small', onClick: () => set({ phase: 'loading',
      message: 'Generating memory GIF…', loaded: false, finished: false, attempt: state.attempt + 1 }) }, 'Retry memory GIF'));
}
