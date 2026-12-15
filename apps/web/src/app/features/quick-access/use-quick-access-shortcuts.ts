import { useEffect } from 'react';
import { useQuickAccessStore } from './quick-access-store';
import { useShortcutReferenceStore } from '../shortcuts/shortcut-reference-store';
import { useSettingsStore } from '../settings/settings-store';
import { usePetSyncStore } from '../pet/pet-sync-store';

export const useQuickAccessShortcuts = () => {
  const open = useQuickAccessStore((state) => state.open);
  const setDesktopShortcut = useQuickAccessStore((state) => state.setDesktopShortcut);

  useEffect(() => {
    const show = () => {
      useShortcutReferenceStore.getState().close();
      useSettingsStore.getState().close();
      usePetSyncStore.getState().close();
      open();
      requestAnimationFrame(() => {
        if (useQuickAccessStore.getState().isOpen) document.getElementById('quick-access-search')?.focus();
      });
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229 || event.altKey || event.shiftKey) return;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        if (!event.repeat) show();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    const desktop = (window.cyberfishDesktop ?? window.cybercat)?.quickAccess;
    const unsubscribe = desktop?.onOpen(show, useQuickAccessStore.getState().close);
    // Escape, outside clicks and actions all end the current desktop session.
    const unsubscribeClose = desktop && useQuickAccessStore.subscribe((state, previous) => {
      if (previous.isOpen && !state.isOpen) desktop.notifyClosed?.();
    });
    let active = true;
    void desktop?.getShortcut().then(({ shortcut, available }) => {
      if (active) setDesktopShortcut(shortcut, available);
    }).catch(() => { /* The in-app shortcut remains available. */ });
    return () => {
      active = false;
      window.removeEventListener('keydown', onKeyDown);
      unsubscribe?.();
      unsubscribeClose?.();
    };
  }, [open, setDesktopShortcut]);
};
