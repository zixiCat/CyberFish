const blank = { images: null, commandBase: '', clearBase: false, model: '', learningKey: '', commandKey: '', clearLearning: false, clearCommand: false };
async function settingsRequest(options) {
  const result = await fetch('/api/settings', { cache: 'no-store', ...options });
  if (!result.ok) {
    const problem = await result.json().catch(() => ({}));
    throw new Error(problem.message || 'Could not reach the web service.');
  }
  return result.json();
}

function Settings({ onSave }) {
  const { isOpen, close } = useSettings();
  const [state, set] = useSetState({ ...blank, reload: 0, doc: null, busy: false, error: '', saved: false });
  const controller = React.useRef();
  const scroll = React.useRef();
  const { doc } = state;
  const dirty = !!doc && (JSON.stringify(state.images) !== JSON.stringify(doc.images) ||
    state.model.trim() !== doc.model ||
    ['learningKey','commandKey','commandBase'].some(k => state[k].trim()) ||
    state.clearLearning || state.clearCommand || state.clearBase);
  const load = () => set({ reload: state.reload + 1 });
  React.useEffect(() => {
    if (!isOpen) return;
    const request = new AbortController();
    controller.current = request;
    set({ ...blank, section: 'OpenAI', doc: null, busy: true, error: '', saved: false });
    settingsRequest({ signal: request.signal }).then(doc => {
      if (!request.signal.aborted) set({ doc, model: doc.model, images: doc.images, busy: false });
    }).catch(() => {
      if (!request.signal.aborted) set({ busy: false, error: 'Could not load settings. Check the web service.' });
    });
    return () => { controller.current.abort(); set({ ...blank, doc: null }); };
  }, [isOpen, state.reload]);
  const change = patch => set({ ...patch, error: '', saved: false });
  const save = async () => {
    if (state.busy || !dirty || !state.model.trim()) return;
    const request = new AbortController();
    controller.current = request;
    set({ error: '', busy: true, saved: false });
    try {
      const doc = await settingsRequest({ method: 'POST', signal: request.signal,
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
          revision: state.doc.revision, images: state.images, model: state.model.trim(),
          learningKey: state.learningKey.trim(), clearLearning: state.clearLearning,
          commandKey: state.commandKey.trim(), clearCommand: state.clearCommand,
          ...(state.doc.hosted ? { commandBase: state.commandBase.trim(), clearBase: state.clearBase } : {}),
        }) });
      if (request.signal.aborted) return;
      set({ ...blank, model: doc.model, images: doc.images, doc, saved: true, busy: false });
      onSave();
      await useCapabilities.getState().refresh();
    } catch (error) {
      if (!request.signal.aborted) set({ error: error.message || 'Could not save.', busy: false });
    }
  };
  React.useEffect(() => {
    if (!isOpen) return;
    const shortcut = e => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== 's') return;
      e.preventDefault();
      if (!e.repeat && !e.isComposing) void save();
    };
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  });
  function secret(label, field, flag, configured, help) {
    const type = field === 'commandBase' ? 'URL' : 'key';
    const hint = state[flag] ? 'Saved ' + type + ' will be cleared' :
      configured ? 'Saved ' + type + ' — leave blank to keep' : 'Not configured';
    return h('div', { className: 'fish-field' },
      h('label', { htmlFor: field }, label),
      h('p', { id: field + '-help', className: 'fish-muted' }, help),
      h(Input.Password, { id: field, value: state[field], 'aria-describedby': field + '-help',
        autoComplete: type === 'URL' ? 'off' : 'new-password', spellCheck: false, placeholder: hint,
        maxLength: type === 'URL' ? 2048 : 4096, disabled: state.busy || state[flag],
        onChange: e => change({ [field]: e.target.value }) }),
      configured && h(Checkbox, { checked: state[flag], disabled: state.busy, 'aria-label': 'Clear saved ' + label,
        onChange: e => change({ [flag]: e.target.checked, [field]: '' }) }, 'Clear saved ' + type));
  }
  const sections = ['OpenAI', ...(doc?.images ? ['Learning images'] : []), 'Commands'];
  const jump = name => {
    const region = scroll.current;
    if (!region) return;
    const target = region.querySelector('#settings-section-' + name.replace(' ', '-'));
    region.scrollTop += target.getBoundingClientRect().top - region.getBoundingClientRect().top;
    set({ section: name });
    region.focus({ preventScroll: true });
  };
  const dismiss = () => { if (!state.busy || !doc) close(); };
  return h(Modal, { open: isOpen, onCancel: dismiss, closable: false,
    title: h('span', { className: 'fish-settings-title' }, 'Settings',
      h('span', { className: 'fish-muted' }, release)),
    width: 'min(880px, calc(100vw - 40px))', className: 'fish-config', destroyOnHidden: true,
    style: { top: 20, paddingBottom: 0, maxWidth: 'calc(100vw - 40px)' },
    styles: {
      container: { padding: 0, height: 'min(780px, calc(100dvh - 40px))', display: 'flex', flexDirection: 'column', overflow: 'hidden' },
      header: { margin: 0, padding: 20 }, body: { flex: 1, minHeight: 0, overflow: 'hidden' },
      footer: { margin: 0, padding: 20 },
    },
    footer: h('div', { className: 'fish-save' },
      state.error && h('div', { role: 'alert' }, state.error, ' ',
        h(Button, { size: 'small', onClick: load, disabled: state.busy }, 'Reload settings')),
      state.saved && h('span', { role: 'status' }, 'Settings saved.'),
      h(Button, { className: 'operation-button', onClick: dismiss, disabled: state.busy && !!doc }, dirty ? 'Cancel' : 'Close'),
      h(Button, { className: 'operation-button', disabled: !dirty || !state.model.trim() || state.busy,
        loading: state.busy && !!doc, onClick: save, 'aria-keyshortcuts': 'Control+S Meta+S' }, 'Save changes')) },
    !doc ? state.busy && h('span', { className: 'fish-padding', role: 'status' }, 'Loading settings…') :
    h('div', { className: 'fish-config-layout' },
      h('nav', { 'aria-label': 'Settings sections' }, sections.map(name =>
        h('button', { type: 'button', key: name, 'aria-current': state.section === name ? 'location' : undefined,
          onClick: () => jump(name) }, name))),
      h('div', { ref: scroll, role: 'region', 'aria-label': 'Settings content', tabIndex: 0, className: 'fish-settings',
        onScroll: e => {
          const node = e.currentTarget;
          const section = node.scrollTop > 0 && node.scrollTop + node.clientHeight >= node.scrollHeight - 2
            ? 'Commands' : [...node.children].reverse().find(child =>
              child.getBoundingClientRect().top <= node.getBoundingClientRect().top + 5)?.getAttribute('aria-label') || 'OpenAI';
          if (state.section !== section) set({ section });
        } },
        h('section', { id: 'settings-section-OpenAI', 'aria-label': 'OpenAI' },
          h('h3', null, 'OpenAI'),
          secret('API key', 'learningKey', 'clearLearning', doc.learningConfigured || doc.legacyLearning,
            doc.legacyLearning ? 'Your previous key belongs to another provider and is inactive. Enter your OpenAI API key once to use Learning.' :
            doc.hosted ? 'Used for Learning and AI read-aloud (GPT-Live 1.1, Marin). Speech charges may apply.' :
              'Used for Learning. Pronunciation uses this device.'),
          h('div', { className: 'fish-field' },
            h('label', { htmlFor: 'fish-model' }, 'Text model'),
            h('p', { className: 'fish-muted' }, 'The OpenAI model used for Learning.'),
            h(Input, { id: 'fish-model', value: state.model, maxLength: doc.hosted ? 160 : 128,
              disabled: state.busy, onChange: e => change({ model: e.target.value }) }))),
        doc.images && h('section', { id: 'settings-section-Learning-images', 'aria-label': 'Learning images' },
          h('h3', null, 'Learning images'),
          h('p', { className: 'fish-muted' }, 'Uses your OpenAI key. Animated GIFs require model and GIF preview access and may incur additional charges.'),
          Object.entries({
            LEARN_IMAGE_ENABLED: 'Generate word and phrase GIFs', LEARN_IMAGE_MODEL: 'Image model',
            LEARN_IMAGE_SIZE: 'Frame size', LEARN_IMAGE_QUALITY: 'Rendering quality',
            LEARN_IMAGE_COMPLEXITY: 'Planning complexity', LEARN_IMAGE_FRAMES: 'Frames per loop',
            LEARN_IMAGE_FRAME_MS: 'Frame delay (ms)',
          }).map(([key, label]) => h('div', { key, className: 'fish-field' },
            h('label', { htmlFor: key }, label),
            h('select', { id: key, value: state.images[key], disabled: state.busy,
              onChange: e => change({ images: { ...state.images, [key]: e.target.value } }) },
              imageChoices[key].map(value => h('option', { key: value, value }, value)))))),
        h('section', { id: 'settings-section-Commands', 'aria-label': 'Commands' },
          h('h3', null, 'Commands'),
          doc.hosted && secret('Command provider base URL', 'commandBase', 'clearBase', doc.commandBaseConfigured,
            'Enter the HTTPS API base for the Qwen scripts, including any version prefix. Changing providers requires replacing or clearing the saved key.'),
          doc.commandsAvailable ? secret('Qwen command key', 'commandKey', 'clearCommand', doc.commandConfigured,
            'Running a Qwen script sends its test request to this provider and may incur charges.') :
            h('p', { className: 'fish-muted' }, 'Qwen provider unavailable on this service.')))));
}
