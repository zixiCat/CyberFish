interface ShortcutKey {
  key: string;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  repeat: boolean;
  isComposing: boolean;
  keyCode: number;
}

export type AppShortcut = 'pet-sync' | 'settings' | 'reference' | 'hints' | 'primary' | 'clear' | 'input' | 'output' | 'theme';

export const resolveShortcutSection = (focusedId: string | undefined, focusVisible: boolean, activeId: string | undefined, hashId: string) => {
  const sections = ['command-library', 'learn'];
  return [focusVisible ? focusedId : undefined, activeId, hashId]
    .map(id => {
      if (id === 'command-output' || id === 'execution-log') return 'command-library';
      return id && ['selection-assistant', 'translation'].includes(id) ? 'learn' : id;
    })
    .find((id) => id && sections.includes(id)) ?? 'learn';
};

export const getAppShortcut = (event: ShortcutKey, includeRepeats = false): AppShortcut | undefined => {
  if (event.isComposing || event.keyCode === 229 || (event.repeat && !includeRepeats)) return;
  if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key === ',') return 'settings';
  if (event.ctrlKey || event.metaKey || event.shiftKey) return;
  if (!event.altKey) return event.key === 'F1' ? 'reference' : event.key === 'F2' ? 'hints' : undefined;
  const actions: Record<string, AppShortcut> = {
    enter: 'primary', backspace: 'clear', i: 'input', o: 'output', t: 'theme', u: 'pet-sync',
  };
  return actions[event.key.toLowerCase()];
};

export const keyTipCodes = (count: number): string[] => {
  const width = Math.max(2, String(count).length);
  return Array.from({ length: count }, (_, index) => String(index + 1).padStart(width, '0'));
};

export const advanceKeyTip = (codes: string[], prefix: string, key: string) => {
  if (!/^\d$/.test(key)) return { prefix };
  const next = prefix + key;
  const matches = codes.filter((code) => code.startsWith(next));
  return { prefix: matches.length ? next : '', match: matches.find((code) => code === next) };
};
