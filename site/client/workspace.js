// The existing shell supplies the same React, Ant Design and Lucide modules as desktop.
const SearchIcon = icon('search', [
  ['circle', { cx: '11', cy: '11', r: '8', key: 'lens' }],
  ['path', { d: 'm21 21-4.34-4.34', key: 'handle' }],
]);
const KeyboardIcon = icon('keyboard', [
  ['rect', { width: '20', height: '16', x: '2', y: '4', rx: '2', key: 'case' }],
  ['path', { d: 'M6 8h.01M10 8h.01M14 8h.01M18 8h.01M8 12h.01M12 12h.01M16 12h.01M7 16h10', key: 'keys' }],
]);
const MoreIcon = icon('ellipsis', [5, 12, 19].map(cx => ['circle', { cx, cy: 12, r: 1, key: String(cx) }]));
const shortcuts = [
  ['Search CyberFish', 'Ctrl + K'], ['Learning', 'Alt + 2'], ['Commands', 'Alt + 1'],
  ['Focus input', 'Alt + I'], ['Learn', 'Enter'], ['Stop Learning', 'Escape'], ['New line', 'Ctrl + Enter'],
  ['Run selected command', 'Alt + Enter'], ['View command output', 'Alt + O'],
  ['Switch theme', 'Alt + T'], ['Settings', 'Ctrl + ,'], ['Keyboard shortcuts', 'F1'],
];
const tool = (name, Icon, onClick, key) => h(Button, { className: 'fish-tool', 'aria-label': name,
  'aria-keyshortcuts': key, icon: h(Icon, { size: 16, 'aria-hidden': true }), onClick });

function Workspace() {
  const [showPet, togglePet] = React.useReducer(visible => !visible, true);
  const [{ commands, revision, dialog, request, searchMask }, set] = useSetState({
    commands: location.hash === '#command-library', revision: 0, dialog: '', request: null, searchMask: false,
  });
  // Retain the opening dialog's mask during its exit animation.
  const open = dialog => set({ dialog, searchMask: dialog === 'Search CyberFish' });
  const close = () => set({ dialog: '' });
  const navigate = (tab, filter) => {
    location.hash = tab;
    set({ dialog: '', commands: tab === 'command-library', request: { tab, filter } });
  };
  React.useEffect(() => {
    if (window.isSecureContext && 'serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).then(r => r.update()).catch(() => {});
    }
    const change = () => { set({ commands: location.hash === '#command-library' }); window.scrollTo(0, 0); };
    const shortcut = event => {
      if (event.isComposing || event.defaultPrevented || event.shiftKey) return;
      const key = event.key.toLowerCase();
      const modifier = event.ctrlKey || event.metaKey;
      if (document.querySelector('[role="dialog"]')) return;
      if (key === 'escape' && !modifier && !event.altKey && !event.repeat && event.keyCode !== 229 &&
          location.hash !== '#command-library') {
        const stop = document.getElementById('fish-stop-learning');
        if (stop) { event.preventDefault(); stop.click(); }
        return;
      }
      let action;
      if (modifier && key === ',') action = () => useSettings.getState().open();
      if (modifier && key === 'k') action = () => open('Search CyberFish');
      if (key === 'f1') action = () => open('Keyboard shortcuts');
      if (event.altKey && !modifier) {
        if (key === '1') action = () => navigate('command-library');
        if (key === '2') action = () => navigate('learn');
        if (key === 'm') action = togglePet;
        if (key === 'i' && location.hash !== '#command-library')
          action = () => document.getElementById('selection-assistant-input')?.focus();
        if (key === 't') action = () => {
          const theme = useTheme.getState();
          const modes = ['system', 'light', 'dark'];
          theme.setPreference(modes[(modes.indexOf(theme.preference) + 1) % modes.length]);
        };
      }
      if (!action) return;
      event.preventDefault();
      if (!event.repeat) action();
    };
    window.addEventListener('hashchange', change);
    window.addEventListener('keydown', shortcut);
    return () => {
      window.removeEventListener('hashchange', change);
      window.removeEventListener('keydown', shortcut);
    };
  }, []);
  return h(React.Fragment, null,
    h(Settings, { onSave: () => set(prev => ({ revision: prev.revision + 1 })) }),
    h('header', { className: 'workspace-navigation' },
      h('div', { className: 'fish-header' },
        h('nav', { 'aria-label': 'Workspace' },
          h('a', { href: '#learn', 'aria-current': !commands ? 'page' : undefined }, 'Learning'),
          h('a', { href: '#command-library', 'aria-current': commands ? 'page' : undefined }, 'Commands')),
        h('div', { className: 'fish-tools', role: 'group', 'aria-label': 'Workspace tools' },
          tool('Search CyberFish', SearchIcon, () => open('Search CyberFish'), 'Control+K Meta+K'),
          h('div', { className: 'fish-themes' }, h(ThemeToggle)),
          h('div', { className: 'fish-keys' }, tool('Keyboard shortcuts', KeyboardIcon, () => open('Keyboard shortcuts'), 'F1')),
          h('div', { className: 'fish-more' }, tool('More tools', MoreIcon, () => open('More tools'))),
          h(SettingsTrigger)))),
    h('main', { className: 'workspace-content fish-content' },
      h('section', { className: 'workspace-section', hidden: commands, 'aria-label': 'Learning workspace' },
        h(Learning, { request })),
      h('section', { className: 'workspace-section', hidden: !commands, 'aria-label': 'Commands' },
        h(Commands, { active: commands, revision, request })),
      showPet && h(FishGirl)),
    h(Modal, { open: !!dialog, rootClassName: searchMask ? 'fish-search-modal' : undefined, title: dialog, onCancel: close, width: 500, footer: null,
      centered: true, destroyOnHidden: true, focusTriggerAfterClose: false, className: 'fish-dialog' },
      dialog === 'Search CyberFish' && h(QuickAccess, { navigate, open, close }),
      dialog === 'Keyboard shortcuts' && h('div', { className: 'fish-shortcuts' },
        shortcuts.map(([label, keys]) => h('div', { key: label }, label, h('kbd', null, keys))),
        h('div', null, h(Button, { onClick: togglePet, 'aria-keyshortcuts': 'Alt+M' },
          showPet ? 'Hide FishGirl' : 'Show FishGirl'), h('kbd', null, 'Alt + M')),
        h('a', { href: '/assets/pets/bigfish/NOTICE.md', target: '_blank', rel: 'noopener' }, 'FishGirl artwork credits')),
      dialog === 'More tools' && h('div', { className: 'fish-overflow' },
        h(ThemeToggle), h(Button, { icon: h(KeyboardIcon, { size: 16 }), onClick: () => open('Keyboard shortcuts') }, 'Keyboard shortcuts'))));
}

function QuickAccess({ navigate, open, close }) {
  const input = React.useRef(null);
  React.useLayoutEffect(() => {
    // Focus after the portal mounts, before the next keyboard event.
    queueMicrotask(() => input.current?.focus({ preventScroll: true }));
  }, []);
  const [{ query, list }, set] = useSetState({ query: '', list: [] });
  React.useEffect(() => {
    const stream = new SSE('/api/commands/stream', { start: false });
    stream.addEventListener('commands', event => {
      set({ list: JSON.parse(event.data).commands });
      stream.close();
    });
    stream.stream();
    return () => stream.close();
  }, []);
  const actions = quickAccessActions(query, commandCatalog(list), {
    navigate, open, settings: () => { close(); useSettings.getState().open(); },
  });
  return h('div', { className: 'fish-search' },
    h(Input, { ref: input, autoFocus: true, 'aria-label': 'Search commands and actions', placeholder: 'Search commands and actions',
      prefix: h(SearchIcon, { size: 16 }), maxLength: 200, value: query,
      onChange: e => set({ query: e.target.value }), onPressEnter: () => actions[0]?.[1]() }),
    h('div', null, actions.map(([name, onClick]) => h(Button, { key: name, type: 'text', block: true, onClick }, name))));
}
