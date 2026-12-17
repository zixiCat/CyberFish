function FishGirl() {
  const video = React.useRef(null);
  const [{ playing }, set] = useSetState({ playing: false });
  React.useEffect(() => {
    const player = video.current;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    let timer;
    let clip = 'idle-idle-breathing';
    const stage = player.parentElement;
    const paused = () => reduced.matches || document.hidden || !stage.offsetWidth;
    const play = next => {
      if (paused()) return;
      if (!player.src || next !== clip) {
        clip = next;
        player.loop = clip === 'idle-idle-breathing' || clip === 'sleep-sleep';
        player.src = '/assets/pets/bigfish/' + clip + '.webm';
      }
      player.play().catch(() => { if (player.paused) set({ playing: false }); });
    };
    const schedule = () => {
      clearTimeout(timer);
      timer = setTimeout(() => play('sleep-fall-asleep'), 120000);
    };
    const activity = () => {
      if (paused()) return;
      if (clip === 'sleep-sleep' || clip === 'sleep-fall-asleep') play('sleep-wake-up');
      schedule();
    };
    const update = () => {
      clearTimeout(timer);
      if (paused()) {
        player.pause();
        if (reduced.matches) set({ playing: false });
      } else {
        play(clip);
        if (clip === 'idle-idle-breathing' || clip === 'sleep-wake-up') schedule();
      }
    };
    // Only the lesson body hides the stage. A viewport resize or tab change
    // should keep the current frame and playback position.
    const observer = new ResizeObserver(update);
    observer.observe(stage);
    player.onended = () => play(clip === 'sleep-fall-asleep' ? 'sleep-sleep' : 'idle-idle-breathing');
    const events = ['pointermove', 'pointerdown', 'keydown', 'input'];
    events.forEach(event => document.addEventListener(event, activity, { passive: true }));
    document.addEventListener('visibilitychange', update);
    reduced.addEventListener('change', update);
    return () => {
      observer.disconnect();
      clearTimeout(timer);
      events.forEach(event => document.removeEventListener(event, activity));
      document.removeEventListener('visibilitychange', update);
      reduced.removeEventListener('change', update);
      player.onended = null;
      player.pause();
    };
  }, []);
  return h('div', { className: 'fish-girl', 'aria-hidden': true },
    h('img', { src: '/assets/pets/bigfish/poster.png', alt: '', hidden: playing }),
    h('video', { ref: video, muted: true, playsInline: true, disablePictureInPicture: true,
      hidden: !playing, onPlaying: () => set({ playing: true }), onError: () => set({ playing: false }) }));
}
