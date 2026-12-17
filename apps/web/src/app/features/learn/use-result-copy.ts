import { animate } from 'motion/react';
import { useRef, type HTMLAttributes } from 'react';
import { HOVER_ENTER_TRANSITION, HOVER_EXIT_TRANSITION } from '../../components/animation/motion-settings';

interface Press { x: number; y: number; start: number }

// Keep the highlight on each line of the value without adding padding to the layout.
const shade = 'color-mix(in srgb, currentColor var(--copy-shade), transparent)';
export const copyValue = {
  className: 'box-decoration-clone rounded-sm',
  style: { backgroundColor: shade, boxShadow: `0 0 0 2px ${shade}` },
};

function highlight(target: HTMLElement, active: boolean, keepIf?: ':hover' | ':focus-visible') {
  // The examples heading and each bullet copy the same list.
  const group = target.closest<HTMLElement>('[data-copy-group]') ?? target;
  if (keepIf && (target.matches(keepIf) || group.querySelector(`[role="button"]${keepIf}`))) return;
  const transition = active ? HOVER_ENTER_TRANSITION : HOVER_EXIT_TRANSITION;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  animate(group, { '--copy-shade': active ? '14%' : '0%' }, reduced ? { duration: 0 } : transition);
}

// Let the browser handle selection, scrolling and the native context menu.
export function useResultCopy(copy: (text: string) => Promise<void>) {
  const press = useRef<Press | null>(null);
  const cancel = () => { press.current = null; };

  return (label: string, value: string): HTMLAttributes<HTMLSpanElement> => ({
    role: 'button',
    tabIndex: 0,
    'aria-description': `Copy ${label}`,
    className: 'cursor-pointer select-text text-pretty wrap-anywhere rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--app-color-primary)',
    onPointerEnter(event) {
      if (event.pointerType !== 'touch') highlight(event.currentTarget, true);
    },
    onPointerLeave(event) {
      if (event.pointerType !== 'touch') highlight(event.currentTarget, false, ':focus-visible');
    },
    onFocus(event) {
      if (event.currentTarget.matches(':focus-visible')) highlight(event.currentTarget, true);
    },
    onBlur(event) {
      highlight(event.currentTarget, false, ':hover');
    },
    onPointerDown(event) {
      press.current = event.button === 0 && event.isPrimary
        ? { x: event.clientX, y: event.clientY, start: event.timeStamp } : null;
    },
    onPointerMove(event) {
      const down = press.current;
      if (down && Math.hypot(event.clientX - down.x, event.clientY - down.y) > 5) cancel();
    },
    onPointerCancel: cancel,
    onContextMenu: cancel,
    onDragStart: cancel,
    onClick(event) {
      const down = press.current;
      cancel();
      // Keyboard hints and assistive technology can dispatch a click without a pointer.
      if (event.detail !== 0 && (!down || event.detail > 1 || event.timeStamp - down.start >= 450
        || Math.hypot(event.clientX - down.x, event.clientY - down.y) > 5
        || window.getSelection()?.isCollapsed === false)) return;
      return copy(value);
    },
    onKeyDown(event) {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      if (event.nativeEvent.isComposing || event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return;
      event.preventDefault();
      if (event.repeat) return;
      return copy(value);
    },
  });
}
