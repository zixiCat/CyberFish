import { animate } from 'motion/react';
import { GLIDE_TRANSITION, HOVER_ENTER_TRANSITION, HOVER_EXIT_TRANSITION } from '../../components/animation/motion-settings';
import { getSelectionBox, type SelectionBox } from '../../components/animation/selection-geometry';

function measure(root: HTMLElement, target: HTMLElement) {
  const metrics = { rect: root.getBoundingClientRect(), offsetWidth: root.offsetWidth, offsetHeight: root.offsetHeight };
  const boxes: SelectionBox[] = [];
  target.querySelectorAll<HTMLElement>('[data-copy-value]').forEach(value => {
    for (const rect of Array.from(value.getClientRects())) {
      const box = getSelectionBox(rect, metrics);
      if (!box) continue;
      // Inline bold runs, mixed scripts and preserved spaces can split one line.
      const line = boxes.at(-1);
      if (line && Math.abs(line.y - box.y) < Math.min(line.height, box.height) / 2) {
        const right = Math.max(line.x + line.width, box.x + box.width);
        const bottom = Math.max(line.y + line.height, box.y + box.height);
        line.x = Math.min(line.x, box.x);
        line.y = Math.min(line.y, box.y);
        line.width = right - line.x;
        line.height = bottom - line.y;
      } else {
        boxes.push(box);
      }
    }
  });
  return boxes;
}

// Split or merge at the last line. All pieces share one opacity, so crossing
// lines never darken each other or cover the label at rest.
function interpolate(from: SelectionBox[], to: SelectionBox[], progress: number) {
  if (progress === 1) return to;
  const mix = (a: number, b: number) => a + (b - a) * progress;
  return Array.from({ length: Math.max(from.length, to.length) }, (_, i) => {
    const a = from[Math.min(i, from.length - 1)];
    const b = to[Math.min(i, to.length - 1)];
    return { x: mix(a.x, b.x), y: mix(a.y, b.y), width: mix(a.width, b.width), height: mix(a.height, b.height) };
  });
}

// React 19 callback ref, shared with the hosted lesson.
export function attachCopyHighlight(element: HTMLElement | null) {
  if (!element?.parentElement) return;
  const root = element.parentElement;
  const layer = element;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  let boxes: SelectionBox[] = [];
  let destination: SelectionBox[] = [];
  let opacity = 0;
  let active: HTMLElement | null = null;
  let pointer: { x: number; y: number } | null = null;
  let glide: { stop(): void } | undefined;
  let fade: { stop(): void } | undefined;
  let frame = 0;
  let gap = 0;

  function paint(next: SelectionBox[]) {
    boxes = next;
    while (layer.childElementCount > boxes.length && layer.lastElementChild) layer.lastElementChild.remove();
    boxes.forEach(({ x, y, width, height }, i) => {
      const line = (layer.children.item(i) as HTMLElement | null) ?? layer.appendChild(document.createElement('span'));
      line.style.cssText = `position:absolute;left:0;top:0;transform:translate(${x - 2}px,${y - 2}px);` +
        `width:${width + 4}px;height:${height + 4}px;border-radius:4px;background:currentColor`;
    });
  }

  function shade(value: number) {
    opacity = value;
    layer.style.opacity = String(value);
  }

  function show(target: HTMLElement | null) {
    const next = target ? measure(root, target) : [];
    if (!next.length) target = null;
    const changed = target !== active;
    if (!reduced.matches && !changed && next.length === destination.length && next.every((box, i) => {
      const previous = destination[i];
      return box.x === previous.x && box.y === previous.y && box.width === previous.width && box.height === previous.height;
    })) return;
    destination = next;
    const wasVisible = active !== null;
    const removed = !target && active && !root.contains(active);
    active = target;
    if (target) {
      glide?.stop();
      const from = boxes;
      if (reduced.matches || !changed || !from.length || !opacity) {
        paint(next);
      } else {
        glide = animate(0, 1, { ...GLIDE_TRANSITION, onUpdate: t => paint(interpolate(from, next, t)) });
      }
    }
    // Do not leave a fading rectangle over unrelated text when streaming removes a row.
    if (reduced.matches || removed) {
      fade?.stop();
      glide?.stop();
      shade(target ? 0.14 : 0);
    } else if (wasVisible !== Boolean(target)) {
      fade?.stop();
      fade = animate(opacity, target ? 0.14 : 0, {
        ...(target ? HOVER_ENTER_TRANSITION : HOVER_EXIT_TRANSITION), onUpdate: shade,
      });
    }
  }

  function group(element: Element | null) {
    const button = element?.closest<HTMLElement>('[data-copy-target]');
    return button && root.contains(button) ? button.closest<HTMLElement>('[data-copy-group]') ?? button : null;
  }
  function focus() {
    return group(root.querySelector('[data-copy-target]:focus-visible'));
  }
  function clearGap() {
    clearTimeout(gap);
    gap = 0;
  }
  function move(event: PointerEvent) {
    if (event.pointerType === 'touch') {
      pointer = null;
      clearGap();
      show(null);
      return;
    }
    pointer = { x: event.clientX, y: event.clientY };
    const target = group(event.target as Element);
    if (!target && active && !reduced.matches) {
      // Bridge short gaps between lines without leaving a parked highlight.
      if (!gap) gap = window.setTimeout(() => { gap = 0; show(focus()); }, 90);
      return;
    }
    clearGap();
    if (target !== active) show(target ?? focus());
  }
  function refresh() {
    frame = 0;
    clearGap();
    const hovered = pointer && group(document.elementFromPoint(pointer.x, pointer.y));
    show(hovered ?? focus());
  }
  function schedule() {
    if (!frame) frame = requestAnimationFrame(refresh);
  }
  function leave() {
    pointer = null;
    clearGap();
    schedule();
  }
  function focusIn(event: FocusEvent) {
    if ((event.target as Element).matches(':focus-visible')) leave();
  }
  const resize = new ResizeObserver(schedule);
  const mutations = new MutationObserver(records => {
    if (records.some(record => !layer.contains(record.target))) schedule();
  });
  resize.observe(root);
  mutations.observe(root, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'class'] });
  const listeners = new AbortController();
  const options = { signal: listeners.signal };
  root.addEventListener('pointerover', move, options);
  root.addEventListener('pointermove', move, options);
  root.addEventListener('pointerleave', leave, options);
  root.addEventListener('pointercancel', leave, options);
  root.addEventListener('focusin', focusIn, options);
  root.addEventListener('focusout', schedule, options);
  window.addEventListener('scroll', schedule, { ...options, capture: true });
  window.addEventListener('resize', schedule, options);
  reduced.addEventListener('change', schedule, options);
  return () => {
    listeners.abort();
    resize.disconnect();
    mutations.disconnect();
    cancelAnimationFrame(frame);
    clearTimeout(gap);
    glide?.stop();
    fade?.stop();
    layer.replaceChildren();
    layer.style.opacity = '0';
  };
}
