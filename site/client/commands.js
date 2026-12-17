// Desktop catalog.ts names and paths are display metadata only. Execution still
// requires a matching operation advertised by the web service.
const builtins = [
  'xgd-autodl-command2run-remote-bashrc',
  'xgd-qwen-chat-llm-test',
  'xgd-qwen-chat-omni-test',
  'xgd-qwen-embed-test',
  'xgd-qwen-rerank-test',
  'zx-copy-command2run-remote-bashrc',
];
function commandCatalog(operations) {
  const rows = builtins.map(name => {
    const folder = name.startsWith('zx-') ? 'zixiCat' : 'xgd';
    const script = 'bash ./commands/' + folder + '/' + name.slice(name.indexOf('-') + 1) + '.bash';
    const operation = operations.find(item => item.name === name);
    const reason = name.endsWith('-remote-bashrc') ? 'This clipboard command requires CyberFish on Windows.'
      : operation ? operation.reason : 'This command is unavailable on the web service.';
    const title = name.endsWith('-remote-bashrc') ? 'Copy the Bash profile to the Windows clipboard' : operation?.title;
    return { name, script, title: title || script, reason };
  });
  return rows.concat(operations.filter(item => !builtins.includes(item.name)));
}

function Commands({ active, revision, request }) {
  const [state, set] = useSetState({ filter: '', list: [], selected: '', text: '', error: '', retry: 0,
    loading: true, running: false, result: '', resultName: '', view: false, status: '', copied: false });
  React.useEffect(() => {
    if (request?.tab === 'command-library' && request.filter !== undefined)
      set({ filter: request.filter, selected: request.filter, view: false });
  }, [request]);
  const running = React.useRef(null);
  const input = React.useRef(null);
  React.useEffect(() => () => running.current?.close(), []);
  React.useEffect(() => {
    if (!active) return;
    let finished = false;
    set({ loading: true, list: [], error: '' });
    const source = new SSE('/api/commands/stream', { start: false });
    const fail = () => {
      if (!finished) set({ loading: false, error: 'Could not load commands. Check the web service.' });
      finished = true;
      source.close();
    };
    source.addEventListener('commands', e => {
      try {
        const { commands } = JSON.parse(e.data);
        if (!Array.isArray(commands)) return fail();
        finished = true;
        set({ list: commandCatalog(commands), loading: false });
        source.close();
      } catch { fail(); }
    });
    source.addEventListener('error', fail);
    source.addEventListener('readystatechange', () => { if (!finished && source.readyState === SSE.CLOSED) fail(); });
    source.stream();
    return () => { finished = true; source.close(); };
  }, [active, revision, state.retry]);
  const query = state.filter.trim().toLowerCase();
  const items = state.list.filter(item => query
    ? [item.name, item.title, item.script].join(' ').toLowerCase().includes(query)
    : item.script);
  const selected = items.find(x => x.name === state.selected) ?? items[0];
  const disabled = !selected || !!selected.reason || state.running || (selected.input && !state.text.trim());
  const run = () => {
    if (disabled || running.current) return;
    const source = new SSE('/api/commands/' + selected.name + '/run', {
      method: 'POST', start: false, headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
      payload: JSON.stringify(selected.input ? { text: state.text } : {}),
    });
    running.current = source;
    set({ resultName: selected.name, result: '', status: 'Running…', running: true, copied: false, view: true });
    let success = false;
    const finish = (ok = false) => {
      if (running.current !== source) return;
      running.current = null;
      source.close();
      set({ running: false, status: ok ? 'Completed' : 'Failed', ...(!ok && {
        result: 'Command did not complete. Check Settings and your connection before retrying.',
      }) });
    };
    source.addEventListener('stdout', e => set({ result: JSON.parse(e.data).text }));
    source.addEventListener('exit', e => { success = JSON.parse(e.data).code === 0; });
    source.addEventListener('done', () => finish(success));
    source.addEventListener('error', () => finish());
    source.addEventListener('failure', () => finish());
    source.addEventListener('readystatechange', () => { if (source.readyState === SSE.CLOSED) finish(); });
    source.stream();
  };
  React.useEffect(() => {
    if (!active) return;
    const key = e => {
      if (!e.altKey || e.repeat || document.querySelector('[role="dialog"]')) return;
      if (e.key.toLowerCase() === 'o') { e.preventDefault(); set({ view: true }); }
      if (e.key === 'Enter') { e.preventDefault(); run(); }
      if (e.key.toLowerCase() === 'i') { e.preventDefault(); input.current?.focus(); }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });
  const copy = async () => {
    try { await navigator.clipboard.writeText(state.result); set({ copied: true }); }
    catch { set({ copied: 'manual' }); }
  };
  return h('div', { className: 'panel fish-list' },
    h('div', { className: 'command-filter fish-actions' },
      h(Input, { ref: input, variant: 'borderless', placeholder: 'Filter commands', 'aria-label': 'Filter commands',
        prefix: h(SearchIcon, { size: 16, 'aria-hidden': true }), value: state.filter,
        onChange: e => set({ filter: e.target.value }) }),
      h(Button, { className: 'operation-button', 'aria-expanded': state.view, onClick: () => set({ view: true }) }, 'View'),
      h(Button, { className: 'operation-button', disabled, loading: state.running, onClick: run,
        'aria-describedby': selected?.reason ? 'command-reason' : undefined }, 'Run'),
      selected?.reason && h('span', { id: 'command-reason', className: 'sr-only' }, selected.reason)),
    state.loading && h('p', { className: 'fish-padding' }, 'Loading commands…'),
    state.error && h('div', { className: 'fish-padding', role: 'alert' }, state.error, ' ',
      h(Button, { onClick: () => set({ retry: state.retry + 1 }) }, 'Retry')),
    !state.loading && !state.error && !items.length && h('p', { className: 'fish-padding' }, 'No matching commands.'),
    items.length > 0 && h('div', { className: 'command-list-scroll' },
      h('div', { className: 'command-list' }, items.map(item =>
        h('div', { key: item.name, className: 'fish-row', 'data-current': selected === item },
          h(Button, { className: 'command-option', type: 'text', 'aria-pressed': selected === item, block: true,
            onClick: () => set({ selected: item.name }) },
            h('span', { className: 'command-name' }, item.name),
            h('span', { className: 'command-value' }, item.script || item.title)),
          selected === item && item.input && h('div', { className: 'fish-argument' },
            h(Input.TextArea, { placeholder: item.hint || 'Text to analyze', 'aria-label': item.hint || 'Text to analyze',
              autoSize: { minRows: 1, maxRows: 5 }, maxLength: 4000, value: state.text,
              onChange: e => set({ text: e.target.value }) })))))),
    h(Modal, { title: 'Command output', open: state.view, onCancel: () => set({ view: false }),
      width: 560, centered: true, footer: null, className: 'fish-dialog' },
      selected?.reason && h('p', null, selected.name + ' — ' + selected.reason, ' ',
        selected.reason.includes('Settings') && h(Button, { onClick: () => {
          set({ view: false }); useSettings.getState().open();
        } }, 'Settings')),
      h('div', { className: 'fish-output-heading' },
        h('span', { role: 'status' }, state.status || 'No command has run yet.'),
        state.result && h(Button, { onClick: copy }, state.copied === true ? 'Copied' : 'Copy')),
      state.copied === 'manual' && h('p', null, 'Select the text to copy it.'),
      state.resultName && h('div', { className: 'terminal-output', role: 'region', 'aria-label': 'Command output', tabIndex: 0 },
        h('pre', { className: 'terminal-line' }, state.resultName + '\n\n' + state.result))));
}
