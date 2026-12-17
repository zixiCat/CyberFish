const speechErrors = {
  session: 'Sign in to CyberFish again to generate speech.',
  setup: 'Add your OpenAI key in web Settings to generate speech.',
  key: 'OpenAI rejected the speech key. Check OpenAI in web Settings.',
  access: 'OpenAI denied speech access. Check GPT-Live and Marin permissions.',
  model: 'Speech requires gpt-live-1.1. Check model access for your OpenAI project.',
  quota: 'OpenAI speech quota exhausted. Check billing and usage limits.',
  rate: 'Too many speech requests. Wait a moment and try again.',
  request: 'OpenAI rejected the speech request. Check GPT-Live and Marin access.',
  endpoint: 'The GPT-Live speech endpoint is unavailable. Try again later.',
  network: 'CyberFish lost its connection to OpenAI speech. Try again.',
  timeout: 'Speech generation timed out. Try again with shorter text.',
  server: 'Could not connect to CyberFish speech. Check your connection and try again.',
  input: 'Read-aloud supports up to 600 characters.',
  generation: 'OpenAI could not finish generating speech. Try again.',
  format: 'The speech audio format was invalid. Generate it again.',
  blocked: 'Playback paused or blocked. Allow sound for this site and tap the speaker again.',
  playback: 'Audio playback failed. Check your audio output or try another browser.',
};

// One controller per mounted lesson. Reuse only its verified, complete clip.
export function createReadout(Context, Stream, update, report) {
  let active, cache;
  function stop(job, code) {
    if (!job || active !== job) return;
    active = null;
    clearTimeout(job.timer);
    job.stream?.close();
    for (const node of job.nodes) {
      node.onended = null;
      node.stop();
      node.disconnect();
    }
    if (job.context) void job.context.close().catch(() => {});
    update({ active: false, loading: false });
    if (code) report(speechErrors[code]);
  }

  function start(text) {
    stop(active);
    if (!text.trim() || text.length > 600) return report(speechErrors.input);
    if (cache?.text !== text) cache = null;
    const job = active = { nodes: new Set(), next: 0, chunks: [], bytes: 0 };
    const fail = code => stop(job, code);
    update({ active: true, loading: true });
    // resume() must run on the tap stack, even for cold generation.
    try {
      const context = job.context = new Context();
      job.timer = setTimeout(() => fail('blocked'), 4000);
      context.resume().then(() => {
        if (active !== job) return;
        clearTimeout(job.timer);
        if (context.state !== 'running') return fail('blocked');
        context.onstatechange = () => {
          if (context.state !== 'running') fail('blocked');
        };
        if (cache) {
          for (const pcm of cache.chunks) play(pcm);
          complete(false);
        } else generate();
      }, () => fail('blocked')).catch(() => fail('playback'));
    } catch { fail('playback'); }

    function play(pcm) {
      if (active !== job) return;
      const context = job.context;
      let buffer;
      try {
        if (typeof pcm !== 'string') throw Error();
        const raw = atob(pcm);
        job.bytes += raw.length;
        if (!raw.length || raw.length % 2 || job.bytes > 5 * 1024 * 1024) throw Error();
        buffer = context.createBuffer(1, raw.length / 2, 24000);
        const samples = buffer.getChannelData(0);
        for (let i = 0; i < samples.length; i++) {
          const bits = raw.charCodeAt(2*i) | raw.charCodeAt(2*i+1) << 8;
          samples[i] = (bits << 16 >> 16) / 32768;
        }
      } catch { return fail('format'); }
      try {
        const node = context.createBufferSource();
        node.buffer = buffer;
        node.connect(context.destination);
        node.onended = () => {
          node.disconnect();
          job.nodes.delete(node);
          if (job.done && !job.nodes.size) stop(job);
        };
        job.next = Math.max(job.next, context.currentTime + 0.04);
        node.start(job.next);
        job.nodes.add(node);
        job.next += buffer.duration;
        if (!job.chunks.length) update({ active: true, loading: false });
        job.chunks.push(pcm);
      } catch { fail('playback'); }
    }
    function complete(verified) {
      if (active !== job) return;
      if (!job.chunks.length) return fail('generation');
      job.done = true;
      clearTimeout(job.timer);
      job.stream?.close();
      if (verified && job.bytes <= 1024 * 1024) cache = { text, chunks: job.chunks };
      if (!job.nodes.size) stop(job);
    }
    function generate() {
      const stream = job.stream = new Stream('/api/learn/speech/run', {
        method: 'POST', start: false, headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
        payload: JSON.stringify({ text }),
      });
      job.timer = setTimeout(() => fail('timeout'), 95000);
      const listen = (name, handle) => stream.addEventListener(name, event => {
        if (active !== job || job.done) return;
        try { handle(JSON.parse(event.data)); } catch { fail('format'); }
      });
      listen('format', data => {
        if (data.encoding !== 'pcm16le' || data.rate !== 24000 || data.channels !== 1) return fail('format');
        job.ready = true;
      });
      listen('audio', data => job.ready ? play(data.pcm) : fail('format'));
      listen('done', data => complete(data.verified === true));
      listen('speechError', ({ code }) => fail(Object.hasOwn(speechErrors, code) ? code : 'generation'));
      const lost = e => {
        if (!job.done) fail(({ 400: 'input', 401: 'session', 403: 'session', 409: 'setup', 429: 'rate' })[e.responseCode] || 'server');
      };
      for (const name of ['error', 'failure']) stream.addEventListener(name, lost);
      stream.addEventListener('readystatechange', e => { if (stream.readyState === Stream.CLOSED) lost(e); });
      stream.stream();
    }
  }
  return { start, toggle: text => active ? stop(active) : start(text),
    dispose() { stop(active); cache = null; } };
}

function HostedSpeech({ text, notify }) {
  const [state, update] = useSetState({ active: false, loading: false });
  const player = React.useRef();
  React.useEffect(() => () => { player.current?.dispose(); player.current = null; }, [text]);
  function speak() {
    player.current ??= createReadout(window.AudioContext || window.webkitAudioContext, SSE, update, msg => notify.error(msg));
    player.current.toggle(text);
  }
  return h(React.Fragment, null, h(VoiceButton, { ...state, available: true,
    label: 'Read ' + text + ' aloud with AI voice', onClick: speak }),
    h('span', { className: 'fish-label' }, 'AI voice'));
}
