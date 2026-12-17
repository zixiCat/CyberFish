import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { theme } from 'antd';
import { useSetState } from 'react-use';
import { advanceKeyTip, getAppShortcut, keyTipCodes, resolveShortcutSection } from './shortcut-keys';
import { ANIMATION_COMPLETE_EVENT } from './animation/motion-settings';
import { useShortcutReferenceStore } from '../features/shortcuts/shortcut-reference-store';
import { useQuickAccessStore } from '../features/quick-access/quick-access-store';
import { useSettingsStore } from '../features/settings/settings-store';
import { usePetSyncStore } from '../features/pet/pet-sync-store';

interface KeyTip {
  code: string;
  element: HTMLElement;
  left: number;
  top: number;
}

const isAvailable = (element: HTMLElement) => {
  if (!element.isConnected || element.matches(':disabled, [aria-disabled="true"], .ant-segmented-item-disabled')) return false;
  if (element.closest('[aria-hidden="true"], [inert]')) return false;
  const style = getComputedStyle(element);
  const rect = element.getBoundingClientRect();
  return style.visibility !== 'hidden' && style.display !== 'none' && Number(style.opacity) !== 0 &&
    rect.width > 0 && rect.height > 0;
};

const activeDialog = () => Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"][aria-modal="true"]'))
  .filter((dialog) => {
    const rect = dialog.getBoundingClientRect();
    const style = getComputedStyle(dialog);
    // A modal still blocks background actions during its entrance/exit fade.
    return rect.width > 0 && rect.height > 0 && style.display !== 'none' && style.visibility !== 'hidden';
  }).at(-1);

const getKeyTips = (): KeyTip[] => {
  const scope = activeDialog() ?? document.querySelector('.app-shell') ?? document;
  const elements = Array.from(scope.querySelectorAll<HTMLElement>('button, [role="button"], .workspace-anchor a, .ant-segmented-item'))
    .filter((element) => {
      if (!isAvailable(element)) return false;
      const rect = element.getBoundingClientRect();
      const left = Math.max(0, rect.left), right = Math.min(window.innerWidth, rect.right);
      const top = Math.max(0, rect.top), bottom = Math.min(window.innerHeight, rect.bottom);
      if (left >= right || top >= bottom) return false;
      const hit = document.elementFromPoint((left + right) / 2, (top + bottom) / 2);
      return hit !== null && element.contains(hit);
    });
  const codes = keyTipCodes(elements.length);
  return elements.map((element, index) => {
    const rect = element.getBoundingClientRect();
    return {
      code: codes[index], element,
      left: Math.min(window.innerWidth - 35, Math.max(5, rect.left + 5)),
      top: Math.min(window.innerHeight - 25, Math.max(5, rect.top - 10)),
    };
  });
};

const activate = (element: HTMLElement | null | undefined) => {
  if (!element || !isAvailable(element)) return;
  (element.querySelector<HTMLElement>('input') ?? element).focus({ preventScroll: true });
  if (isAvailable(element)) element.click();
};

const activeSection = () => {
  const focus = document.activeElement as HTMLElement | null;
  const rect = focus?.getBoundingClientRect();
  const navigationBottom = document.querySelector('.workspace-navigation')?.getBoundingClientRect().bottom ?? 0;
  const visible = !!focus && isAvailable(focus) && !!rect && rect.bottom > navigationBottom && rect.top < window.innerHeight && rect.right > 0 && rect.left < window.innerWidth;
  const focusedId = focus?.closest<HTMLElement>('.workspace-section')?.id;
  const activeId = document.querySelector<HTMLAnchorElement>('.workspace-anchor .ant-anchor-link-title-active')?.hash.slice(1);
  return document.getElementById(resolveShortcutSection(focusedId, visible, activeId, window.location.hash.slice(1)));
};

export const KeyboardShortcuts = () => {
  const { token } = theme.useToken();
  const toggleReference = useShortcutReferenceStore((state) => state.toggle);
  const closeQuickAccess = useQuickAccessStore((state) => state.close);
  const [{ tips, prefix }, setState] = useSetState({ tips: [] as KeyTip[], prefix: '' });

  useEffect(() => {
    const dismiss = () => setState({ tips: [], prefix: '' });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (event.isComposing || event.keyCode === 229) { if (tips.length) dismiss(); return; }
      const action = getAppShortcut(event, true);
      const consume = () => { event.preventDefault(); event.stopImmediatePropagation(); };
      if (action && event.repeat) { consume(); return; }
      if (action === 'pet-sync') {
        consume(); dismiss(); closeQuickAccess();
        useShortcutReferenceStore.getState().close();
        useSettingsStore.getState().close();
        usePetSyncStore.getState().open();
        return;
      }
      if (action === 'settings') {
        consume();
        dismiss();
        useSettingsStore.getState().toggle();
        return;
      }
      if (action === 'reference') {
        consume();
        dismiss();
        closeQuickAccess();
        useSettingsStore.getState().close();
        usePetSyncStore.getState().close();
        toggleReference();
        return;
      }
      if (action === 'hints') {
        consume();
        setState({ tips: tips.length ? [] : getKeyTips(), prefix: '' });
        return;
      }
      if (tips.length) {
        if (event.key === 'Escape') { consume(); dismiss(); return; }
        if (event.ctrlKey || event.metaKey || event.altKey || event.key === 'Tab') { dismiss(); return; }
        consume();
        if (event.repeat) return;
        if (event.key === 'Backspace') { setState({ prefix: prefix.slice(0, -1) }); return; }
        const next = advanceKeyTip(tips.map((tip) => tip.code), prefix, event.key);
        if (next.match) {
          const element = tips.find((tip) => tip.code === next.match)?.element;
          dismiss();
          activate(element);
        } else setState({ prefix: next.prefix });
        return;
      }
      if (event.key === 'Escape' && !event.repeat && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
        if (activeDialog() || useQuickAccessStore.getState().isOpen) return;
        const stop = activeSection()?.querySelector<HTMLElement>('[data-shortcut="stop-learning"]');
        if (stop && isAvailable(stop)) { consume(); activate(stop); }
        return;
      }
      if (!action) return;
      consume();
      if (activeDialog()) return;
      const section = activeSection();
      if (action === 'primary' || action === 'clear') {
        activate(section?.querySelector<HTMLElement>(`[data-shortcut="${action}"]`));
      } else if (action === 'input') {
        section?.querySelector<HTMLElement>('textarea:not(:disabled), input:not(:disabled)')?.focus();
      } else if (action === 'theme') {
        document.querySelector<HTMLElement>('.ant-segmented input:checked')?.focus({ preventScroll: true });
      } else if (action === 'output') {
        document.querySelector<HTMLAnchorElement>('.workspace-anchor a[href="#command-library"]')?.click();
        activate(document.querySelector<HTMLElement>('#command-output button'));
      }
    };
    const refresh = () => { if (tips.length && !prefix) setState({ tips: getKeyTips() }); };
    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('pointerdown', dismiss, true);
    document.addEventListener('animationend', refresh, true);
    document.addEventListener('transitionend', refresh, true);
    window.addEventListener(ANIMATION_COMPLETE_EVENT, refresh);
    window.addEventListener('resize', dismiss);
    window.addEventListener('scroll', dismiss, true);
    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('pointerdown', dismiss, true);
      document.removeEventListener('animationend', refresh, true);
      document.removeEventListener('transitionend', refresh, true);
      window.removeEventListener(ANIMATION_COMPLETE_EVENT, refresh);
      window.removeEventListener('resize', dismiss);
      window.removeEventListener('scroll', dismiss, true);
    };
  }, [tips, prefix, setState, toggleReference, closeQuickAccess]);

  if (!tips.length) return null;
  return createPortal(
    <div className="pointer-events-none fixed inset-0 z-2000" data-shortcut-hints="true">
      <div role="status" className="sr-only">Keyboard shortcuts. Type the number on a control. Escape closes hints.</div>
      {tips.filter((tip) => tip.code.startsWith(prefix)).map((tip) => (
        <span key={tip.code} aria-hidden="true" data-shortcut-code={tip.code}
          className="fixed rounded border px-1.25 text-sm leading-5 font-medium"
          style={{ left: tip.left, top: tip.top, color: token.colorText, background: token.colorBgElevated, borderColor: token.colorBorder }}>
          {tip.code}
        </span>
      ))}
      <div className="fixed bottom-5 left-1/2 -translate-x-1/2 rounded border px-5 py-2.5 text-sm"
        style={{ color: token.colorText, background: token.colorBgElevated, borderColor: token.colorBorder, borderRadius: token.borderRadiusLG }}>
        Type a number to activate · {prefix || '…'} · F1 all shortcuts · Esc to close
      </div>
    </div>, document.body,
  );
};
