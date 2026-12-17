export interface ShortcutReferenceEntry {
  id: string;
  action: string;
  keys: readonly string[];
  description?: string;
  status?: 'Loading' | 'Unavailable' | 'Not configured';
}

export interface ShortcutReferenceGroup {
  id: string;
  title: string;
  description?: string;
  shortcuts: readonly ShortcutReferenceEntry[];
}

export interface ShortcutReferenceConfiguration {
  desktopShortcut: string;
  desktopShortcutAvailable: boolean;
  desktopAvailable: boolean;
  selectionAssistantShortcut: string | null;
  selectionSpeakerShortcut: string | null;
  isLoading: boolean;
  error: string | null;
}

const inAppGroups: readonly ShortcutReferenceGroup[] = [
  {
    id: 'general', title: 'Search and help',
    shortcuts: [
      { id: 'quick-search', action: 'Open Quick search', keys: ['Ctrl+K', 'Cmd+K'] },
      { id: 'settings', action: 'Open or close Settings', keys: ['Ctrl+,', 'Cmd+,'] },
      { id: 'save-settings', action: 'Save settings', keys: ['Ctrl+S', 'Cmd+S'], description: 'While Settings is open. Restart CyberFish to apply saved changes.' },
      { id: 'reference', action: 'Open or close keyboard shortcut reference', keys: ['F1'] },
      { id: 'hints', action: 'Show or hide numbered button hints', keys: ['F2'], description: 'Hints appear on available controls in the current page or dialog.' },
      { id: 'activate-hint', action: 'Activate a numbered control', keys: ['Number keys'], description: 'With F2 hints visible, type the complete number, including its leading zero.' },
      { id: 'correct-hint', action: 'Correct a partially typed hint', keys: ['Backspace'], description: 'With numbered hints visible, remove the last digit.' },
      { id: 'dismiss', action: 'Dismiss hints, Quick search, or the active dialog', keys: ['Escape'] },
      { id: 'focus', action: 'Move focus forward or backward', keys: ['Tab', 'Shift+Tab'] },
      { id: 'activate-focus', action: 'Activate a focused button', keys: ['Enter', 'Space'] },
    ],
  },
  {
    id: 'workspace', title: 'Workspace',
    description: 'Workspace actions apply to the active tool and are paused while a dialog is open.',
    shortcuts: [
      { id: 'commands', action: 'Switch to Command Library', keys: ['Alt+1'] },
      { id: 'learn', action: 'Switch to Learning', keys: ['Alt+2', 'Alt+3'], description: 'Former Assistant and Translation shortcuts both open Learning.' },
      { id: 'next-tool', action: 'Switch to the next tool', keys: ['Ctrl+Tab'] },
      { id: 'previous-tool', action: 'Switch to the previous tool', keys: ['Ctrl+Shift+Tab'] },
      { id: 'primary', action: 'Run the active tool\'s primary action', keys: ['Alt+Enter'], description: 'Run a command or submit text to Learning.' },
      { id: 'input', action: 'Focus the active tool\'s input', keys: ['Alt+I'] },
      { id: 'clear', action: 'Clear the active tool\'s input', keys: ['Alt+Backspace'], description: 'Available when the tool has a Clear action.' },
      { id: 'output', action: 'Open command output', keys: ['Alt+O'] },
      { id: 'theme', action: 'Focus the theme selector', keys: ['Alt+T'], description: 'Then use Left / Right to choose System, Light, or Dark.' },
    ],
  },
  {
    id: 'text', title: 'Commands and text input',
    shortcuts: [
      { id: 'filter-choice', action: 'Choose a command in the command filter', keys: ['Up', 'Down'], description: 'While the command filter is focused.' },
      { id: 'filter-run', action: 'Run the selected filtered command', keys: ['Enter'], description: 'While the command filter is focused.' },
      { id: 'stop-learning', action: 'Stop the current Learning request', keys: ['Escape'] },
      { id: 'submit-text', action: 'Submit text to Learning', keys: ['Enter'], description: 'While its text input is focused.' },
      { id: 'newline', action: 'Insert a new line in a text area', keys: ['Ctrl+Enter', 'Cmd+Enter', 'Shift+Enter'] },
    ],
  },
  {
    id: 'palette', title: 'Inside Quick search',
    shortcuts: [
      { id: 'search-choice', action: 'Choose a search result', keys: ['Up', 'Down'] },
      { id: 'search-select', action: 'Open or run the selected result', keys: ['Enter'] },
      { id: 'search-close', action: 'Close Quick search', keys: ['Escape'] },
    ],
  },
  {
    id: 'companion', title: 'Companion',
    shortcuts: [
      { id: 'pet-toggle', action: 'Hide or show the companion', keys: ['Alt+M'] },
      { id: 'pet-options', action: 'Open companion options', keys: ['Alt+Shift+M'] },
      { id: 'pet-sync', action: 'Open fish girl animation sync', keys: ['Alt+U'] },
      { id: 'pet-sync-start', action: 'Sync animations', keys: ['Ctrl+Enter', 'Cmd+Enter'], description: 'While the Animation sync dialog is open.' },
      { id: 'pet-move', action: 'Move the focused companion by 10 pixels', keys: ['Arrow keys'], description: 'Focus the companion first. Movement is unavailable while its position is pinned.' },
      { id: 'pet-move-fast', action: 'Move the focused companion by 40 pixels', keys: ['Shift+Arrow keys'], description: 'Focus the companion first. Movement is unavailable while its position is pinned.' },
    ],
  },
];

const selectionShortcut = (
  id: string, action: string, shortcut: string | null, configuration: ShortcutReferenceConfiguration,
): ShortcutReferenceEntry => {
  if (configuration.isLoading) return { id, action, keys: [], status: 'Loading', description: 'Loading the configured shortcut…' };
  if (configuration.error || shortcut === null) return {
    id, action, keys: [], status: 'Unavailable', description: configuration.error ?? 'Shortcut configuration is unavailable.',
  };
  if (!shortcut.trim()) return { id, action, keys: [], status: 'Not configured' };
  return { id, action, keys: [shortcut], description: 'Configured shortcut; requires the desktop app and its native helper.' };
};

export const buildShortcutReferenceGroups = (configuration: ShortcutReferenceConfiguration): ShortcutReferenceGroup[] => {
  const desktopShortcut = configuration.desktopShortcut.trim();
  const desktopSearch: ShortcutReferenceEntry = {
    id: 'desktop-search', action: 'Open Quick search from another app', keys: desktopShortcut ? [desktopShortcut] : [],
    ...(!configuration.desktopShortcutAvailable ? { status: 'Unavailable' as const } : {}),
    description: configuration.desktopShortcutAvailable
      ? 'Registered by the desktop app. Works while CyberFish is running.'
      : !configuration.desktopAvailable
        ? 'Requires the desktop app; no active global shortcut is available in this browser.'
        : desktopShortcut
          ? 'The desktop app could not register this configured shortcut.'
          : 'The desktop app has not provided an available shortcut.',
  };
  return [
    ...inAppGroups,
    {
      id: 'desktop', title: 'Global desktop shortcuts',
      description: 'Use CyberFish from other apps. Configured selection shortcuts are shown when the service can be reached.',
      shortcuts: [
        desktopSearch,
        selectionShortcut('selection-assistant', 'Open selected text in Learning', configuration.selectionAssistantShortcut, configuration),
        selectionShortcut('selection-speaker', 'Read selected text aloud with Selection Speaker', configuration.selectionSpeakerShortcut, configuration),
      ],
    },
  ];
};

const normalizeSearch = (value: string) => value.toLowerCase()
  .replace(/\bcontrol\b/g, 'ctrl').replace(/\bcommand\b/g, 'cmd').replace(/\boption\b/g, 'alt')
  .replace(/\breturn\b/g, 'enter').replace(/\besc\b/g, 'escape').replace(/[\s+]+/g, '');

const modifierNames = new Set(['ctrl', 'cmd', 'alt', 'shift', 'meta', 'win']);
const chordQuery = (query: string) => {
  const parts = query.trim().split(/[\s+]+/).map(normalizeSearch).filter(Boolean);
  if (parts.length < 2 || !parts.slice(0, -1).every((part) => modifierNames.has(part))) return;
  const last = parts.at(-1) ?? '';
  if (modifierNames.has(last) || /^(?:[a-z0-9]|f\d{1,2}|enter|escape|tab|space|backspace|up|down|left|right)$/.test(last)) {
    return parts.join('');
  }
  return undefined;
};

export const filterShortcutReferenceGroups = (groups: readonly ShortcutReferenceGroup[], query: string): ShortcutReferenceGroup[] => {
  const terms = query.trim().split(/\s+/).map(normalizeSearch).filter(Boolean);
  if (!terms.length) return [...groups];
  const chord = chordQuery(query);
  return groups.flatMap((group) => {
    const shortcuts = group.shortcuts.filter((entry) => {
      if (chord) return entry.keys.some((key) => normalizeSearch(key).includes(chord));
      const text = normalizeSearch([group.title, group.description, entry.action, ...entry.keys, entry.description, entry.status].filter(Boolean).join(' '));
      return terms.every((term) => text.includes(term));
    });
    return shortcuts.length ? [{ ...group, shortcuts }] : [];
  });
};
