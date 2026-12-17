import { useRef, type HTMLAttributes } from 'react';

interface Press { x: number; y: number; start: number }

export const copyValue = { 'data-copy-value': true };

// Let the browser handle selection, scrolling and the native context menu.
export function useResultCopy(copy: (text: string) => Promise<void>) {
  const press = useRef<Press | null>(null);
  const cancel = () => { press.current = null; };

  return (label: string, value: string): HTMLAttributes<HTMLSpanElement> & { 'data-copy-target': true } => ({
    'data-copy-target': true,
    role: 'button',
    tabIndex: 0,
    'aria-description': `Copy ${label}`,
    className: 'cursor-pointer select-text text-pretty wrap-anywhere rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--app-color-primary)',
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
