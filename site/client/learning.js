const learningErrors = {
  key: 'OpenAI rejected the API key. Check Settings under OpenAI.',
  access: 'The provider denied access. Check project permissions and model access.',
  model: 'The provider could not use this model. Check Text model and your access in Settings.',
  quota: 'The provider reported insufficient quota. Check your API billing and usage limits.',
  rate: 'The provider rate limit was reached. Wait a moment before trying again.',
  endpoint: 'The OpenAI Responses API is unavailable. Try again later.',
  request: 'The provider rejected the request. Check that your model supports the Responses API.',
  network: 'CyberFish could not reach OpenAI. Try again later.',
  timeout: 'The provider took longer than 60 seconds. Try a shorter input.',
  upstream: 'The provider is temporarily unavailable. Try again later.',
  incomplete: 'The provider stopped before the answer was complete. Try a shorter input.',
  refusal: 'The provider declined this input. Try rephrasing it.',
  format: 'The provider returned an unreadable lesson. Check that the model supports JSON answers.',
  session: 'Your web session is unavailable. Reload CyberFish and sign in again.',
  setup: 'Check the API key under OpenAI in Settings.',
  busy: 'Wait for the current Learning request to finish.',
  input: 'Enter 1 to 4000 characters.',
  stream: 'The connection to CyberFish ended before the lesson arrived. Check your connection and reload.',
};

function Learning({ request }) {
  const { learning } = useCapabilities();
  const [state, set] = useSetState({ text: '', busy: false, result: null, error: '' });
  const pending = React.useRef();
  React.useEffect(() => {
    if (request?.tab === 'learn' && request.filter) {
      set({ text: request.filter });
      document.getElementById('selection-assistant-input')?.focus();
    }
  }, [request]);
  React.useEffect(() => () => {
    const stream = pending.current;
    pending.current = null;
    stream?.close();
  }, []);
  const stop = () => {
    const stream = pending.current;
    if (!stream) return;
    // close() can synchronously dispatch readystatechange.
    pending.current = null;
    stream.close();
    set({ busy: false, result: null, error: '' });
    document.getElementById('selection-assistant-input')?.focus();
  };
  const submit = () => {
    if (!learning) { useSettings.getState().open(); return; }
    const input = state.text.trim();
    if (!input || pending.current) return;
    const stream = new SSE('/api/selection-assistant/run', {
      method: 'POST', start: false, headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
      payload: JSON.stringify({ inputText: input }),
    });
    pending.current = stream;
    set({ busy: true, result: null, error: '', input });
    const finish = (result, error = '') => {
      if (pending.current !== stream) return;
      pending.current = null;
      stream.close();
      set({ busy: false, result, error, input });
    };
    const fail = code => finish(null, Object.hasOwn(learningErrors, code) ? learningErrors[code] : learningErrors.stream);
    stream.addEventListener('entry', e => {
      try {
        if (pending.current !== stream) return;
        const { entry } = JSON.parse(e.data);
        if (entry.status === 'error') fail(entry.errorCode || 'request');
        if (entry.status === 'streaming' && entry.outputText) {
          const result = JSON.parse(entry.outputText);
          if ('chinese' in result || 'image' in result || /\p{Script=Han}/u.test(entry.outputText)) return;
          set({ result: { ...result, image: entry.image } });
        }
        if (entry.status === 'complete') finish({ ...parseLesson(entry.outputText, input), image: entry.image });
      } catch { fail('format'); }
    });
    for (const event of ['done', 'error', 'failure']) stream.addEventListener(event, e => {
      fail(({ 400: 'input', 401: 'session', 403: 'session', 409: 'setup', 429: 'busy' })[e.responseCode]);
    });
    stream.addEventListener('readystatechange', () => { if (stream.readyState === SSE.CLOSED) fail(); });
    stream.stream();
  };
  return h('section', { className: 'panel', 'aria-label': 'Learning' },
    h('form', { className: 'text-composer-toolbar flex items-start', onSubmit: e => { e.preventDefault(); submit(); } },
      h('label', { className: 'sr-only', htmlFor: 'selection-assistant-input' }, 'Word, phrase or sentence'),
      h('div', { className: 'relative fish-learning-input' },
        h('span', { 'aria-hidden': true, className: 'pointer-events-none absolute left-0 text-(--app-text-secondary)' },
          h(BookIcon, { size: 16 }),
          !state.text && h('span', { className: 'fish-placeholder' },
            h('span', { className: 'fish-prompt-full' }, 'A word, phrase or sentence…'),
            h('span', { className: 'fish-prompt-short' }, 'A word or sentence…'))),
        h(SubmitTextArea, { id: 'selection-assistant-input', variant: 'borderless', allowClear: false,
          'aria-keyshortcuts': 'Alt+I', 'aria-describedby': 'fish-submit-help', placeholder: ' ',
          classNames: { textarea: 'px-0! py-[5px]! pl-[26px]!' },
          value: state.text, onValueChange: text => set({ text }), onSubmit: submit, submitDisabled: state.busy,
          autoSize: { minRows: 1, maxRows: 10 }, maxLength: 4000 }),
        state.text && h(Button, { htmlType: 'button', type: 'text', className: 'fish-learning-clear',
          'aria-label': 'Clear Learning input', onMouseDown: e => e.preventDefault(),
          onClick: () => { set({ text: '' }); document.getElementById('selection-assistant-input')?.focus(); } },
          h('svg', { width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
            strokeWidth: 2, strokeLinecap: 'round', 'aria-hidden': true }, h('path', { d: 'm18 6-12 12M6 6l12 12' })))),
      h('div', null,
        h('span', { id: 'fish-submit-help', className: 'sr-only' }, 'Enter sends. Ctrl+Enter or Cmd+Enter adds a line. Escape stops Learning.'),
        state.busy
          ? h(Button, { htmlType: 'button', className: 'operation-button', id: 'fish-stop-learning',
              'aria-keyshortcuts': 'Escape', onClick: event => { event.preventDefault(); stop(); } }, 'Stop')
          : h(Button, { htmlType: 'submit', className: 'operation-button', 'data-shortcut': 'primary',
              'aria-keyshortcuts': 'Enter', disabled: !state.text.trim() }, 'Learn'))),
    !state.busy && !state.error && !state.result
      ? h('div', { className: 'fish-intro' },
        h('p', null, 'Explore a word, remember its meaning, or improve a sentence. Chinese stays hidden until you reveal it.'))
      : h('div', { className: 'fish-lesson-body' },
        state.error && h('span', { role: 'alert' }, state.error),
        state.result && h(LearningResult, { result: state.result, input: state.input, complete: !state.busy }),
        state.busy && h('span', { role: 'status' }, state.result ? 'Writing…' : 'Preparing English learning clues…')));
}

function useCopy(notify) {
  const press = React.useRef(null);
  const cancel = () => { press.current = null; };
  const copy = async text => {
    try { await navigator.clipboard.writeText(text); notify.success('Copied to clipboard'); }
    catch { notify.error('Could not copy to clipboard'); }
  };
  return (label, text) => ({
    role: 'button', tabIndex: 0, className: 'fish-copy', 'data-copy-target': true, 'aria-description': 'Copy ' + label,
    onPointerDown(e) {
      press.current = e.button === 0 && e.isPrimary ? { x: e.clientX, y: e.clientY, start: e.timeStamp } : null;
    },
    onPointerMove(e) {
      const down = press.current;
      if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) cancel();
    },
    onPointerCancel: cancel, onContextMenu: cancel, onDragStart: cancel,
    onClick(e) {
      const down = press.current;
      cancel();
      if (e.detail && (!down || e.detail > 1 || e.timeStamp - down.start >= 450 ||
          Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5 || window.getSelection()?.isCollapsed === false)) return;
      void copy(text);
    },
    onKeyDown(e) {
      if (!['Enter', ' '].includes(e.key) || e.nativeEvent.isComposing ||
          e.altKey || e.metaKey || e.ctrlKey || e.shiftKey) return;
      e.preventDefault();
      if (!e.repeat) void copy(text);
    },
  });
}

function DeviceSpeech({ text, notify }) {
  const [{ speaking }, set] = useSetState({ speaking: false });
  const current = React.useRef();
  const supported = 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window;
  function stop() {
    if (!current.current) return;
    current.current = null;
    speechSynthesis.cancel();
  }
  React.useEffect(() => stop, []);
  function speak() {
    if (speaking) { stop(); set({ speaking: false }); return; }
    try {
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = 'en-US';
      const voice = speechSynthesis.getVoices().find(v => v.lang === 'en-US');
      if (voice) utterance.voice = voice;
      utterance.onend = utterance.onerror = e => {
        if (current.current !== utterance) return;
        current.current = null;
        set({ speaking: false });
        if (e.type === 'error' && !['canceled','interrupted'].includes(e.error))
          notify.error('Device speech failed. Check your English voice and sound permissions.');
      };
      speechSynthesis.cancel();
      current.current = utterance;
      speechSynthesis.speak(utterance);
      set({ speaking: true });
    } catch { current.current = null; notify.error('Device speech is unavailable. Check your English voice settings.'); }
  }
  return h(VoiceButton, { available: supported, active: speaking, loading: false,
    label: speaking ? 'Stop reading' : 'Read ' + text + ' aloud', onClick: speak });
}

function LearningResult({ result, input, complete }) {
  const { learning, speech } = useCapabilities();
  const [{ revealed }, set] = useSetState({ revealed: false });
  const [notify, holder] = messageApi.useMessage();
  const copy = useCopy(notify);
  const word = result.kind === 'word';
  const vocabulary = word || result.kind === 'phrase';
  const field = (label, text, copyLabel = label) => text && h('span', copy(copyLabel, text),
    h('span', { className: 'fish-label' }, label + ': '), h('span', { className: 'fish-value', 'data-copy-value': true }, text));
  const row = (label, text) => text && h('div', null, field(label, text));
  const mnemonic = displayMnemonic(result);
  const verbForms = readVerbForms(result.kind, result.partsOfSpeech, result.verbForms);
  const examples = vocabulary && copy('examples', result.examples.join('\n'));
  return h('article', { className: 'fish-lesson', 'aria-label': 'Learning result' }, holder,
    h('div', { ref: copyHighlight.attachCopyHighlight, className: 'fish-highlight', 'aria-hidden': true }),
    h('h2', null, result.headword),
    result.kind !== 'sentence' && h('div', { className: 'fish-tools' },
      readPartsOfSpeech(result.kind, result.partsOfSpeech).map(part =>
        h('span', { key: part, className: 'fish-pos' },
          h('span', { ...copy('part of speech', part), 'aria-label': partNames[part] },
            h('span', { className: 'fish-value', 'data-copy-value': true }, part)))),
      complete && learning && h(speech ? HostedSpeech : DeviceSpeech, {
        text: vocabulary ? result.headword : result.suggestion, notify }),
      result.ipa && h('span', copy('IPA', result.ipa), h('span', { className: 'fish-value', 'data-copy-value': true }, result.ipa)),
      verbForms && h('span', { className: 'fish-verb-forms' },
        field('Past', verbForms.pastTense.join(' / '), 'Past tense'),
        verbForms.pastTense.length > 0 && verbForms.pastParticiple.length > 0 && h('span', { 'aria-hidden': true }, ' · '),
        field('Past participle', verbForms.pastParticiple.join(' / ')))),
    !/\p{Script=Han}/u.test(input) && row('Original', input),
    row('Corrected', result.correction ?? 'No correction needed.'),
    row('Suggestion', result.suggestion), row('Casual', result.casual),
    result.similar.length > 0 && row('Similar', result.similar.join(' · ')),
    row('Simple', result.simple), row('Explanation', result.explanation),
    mnemonic && h('div', { 'aria-label': 'Mnemonic' },
      h('span', copy('mnemonic', mnemonic.text),
        h('span', { className: 'fish-label' }, 'Mnemonic: '),
        h('span', { className: 'fish-value', 'data-copy-value': true },
          mnemonic.prefix,
          mnemonic.parts.map(({ chunk, meaning }, index) => h(React.Fragment, { key: index },
            index > 0 && ' + ', h('strong', null, chunk), '\u00a0(' + meaning + ')')),
          mnemonic.suffix))),
    vocabulary && result.examples.length > 0 && h('section', { 'aria-label': 'Examples', className: 'fish-examples', 'data-copy-group': true },
      h('span', examples, h('span', { className: 'fish-label' }, 'Examples')),
      h('ul', null, result.examples.map((text, index) => h('li', { key: index },
        h('span', { ...examples, tabIndex: -1 }, h('span', { className: 'fish-value', 'data-copy-value': true }, text)))))),
    complete && h(Button, { 'aria-expanded': revealed, 'aria-controls': 'fish-meaning', onClick: () => set({ revealed: !revealed }) },
      revealed ? 'Hide Chinese' : 'Reveal Chinese'),
    complete && h('div', { id: 'fish-meaning', hidden: !revealed }, revealed && h('section', {
      lang: 'zh-Hans', 'aria-label': 'Chinese meaning and explanation', className: 'fish-meaning' },
      row('Meaning', result.chinese.meaning), row('Explanation', result.chinese.explanation))),
    vocabulary && result.image && h(MemoryGif, { key: result.image.signature, ticket: result.image, word: result.headword }));
}
