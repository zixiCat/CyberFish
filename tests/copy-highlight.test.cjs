const assert = require('node:assert/strict');
const { test } = require('node:test');
const { runInNewContext } = require('node:vm');
const { buildSync } = require('esbuild');

const source = buildSync({
  entryPoints: ['apps/web/src/app/features/learn/copy-highlight.ts'],
  bundle: true, external: ['motion/react'], format: 'cjs', write: false,
}).outputFiles[0].text;

function fixture() {
  const events = {}, animations = [];
  const listen = (name, handler, { signal }) => {
    events[name] = handler;
    signal.addEventListener('abort', () => delete events[name]);
  };
  const reduced = { addEventListener: listen, matches: false };
  let frame, timer, mutation, focus, hovered;
  const root = {
    offsetWidth: 300, offsetHeight: 200, addEventListener: listen,
    getBoundingClientRect: () => ({ left: 10, top: 20, width: 300, height: 200 }),
    contains: item => !item.removed, querySelector: () => focus,
  };
  const layer = {
    parentElement: root, children: Object.assign([], { item(i) { return this[i]; } }), style: {}, contains: node => node === layer,
    get childElementCount() { return this.children.length; },
    get lastElementChild() { return this.children.at(-1); },
    replaceChildren() { this.children = []; },
    appendChild(line) { this.children.push(line); return line; },
  };
  const module = {};
  runInNewContext(source, {
    module, AbortController,
    require: name => {
      assert.equal(name, 'motion/react');
      return { animate(from, to, options) {
        const animation = { ...options, from, to, stop() { this.stopped = true; } };
        animations.push(animation);
        return animation;
      } };
    },
    window: { addEventListener: listen, matchMedia: () => reduced, setTimeout(fn) { timer = fn; return 1; } },
    clearTimeout() { timer = null; },
    requestAnimationFrame(fn) { frame = fn; return 1; }, cancelAnimationFrame() { frame = null; },
    ResizeObserver: class { observe() {} disconnect() {} },
    MutationObserver: class { constructor(fn) { mutation = fn; } observe() {} disconnect() {} },
    document: {
      elementFromPoint: () => hovered,
      createElement: () => ({ style: {}, remove() { layer.children.pop(); } }),
    },
  });
  const dispose = module.exports.attachCopyHighlight(layer);
  function target(...rects) {
    return { closest(selector) { return selector === '[data-copy-target]' ? this : null; },
      matches: () => true, querySelectorAll: () => [{ getClientRects: () => rects }] };
  }
  return {
    layer, animations, reduced, target, events, dispose,
    move(item, pointerType = 'mouse') { hovered = item; events.pointerover({ target: item, pointerType }); },
    focus(item) { focus = item; events.focusin({ target: item }); frame(); },
    update(item) { mutation([{ target: item }]); frame(); },
    gap: () => timer, line: i => layer.children[i].style.cssText,
  };
}

const first = { left: 32, top: 42, width: 46, height: 16 };
const second = { left: 52, top: 82, width: 126, height: 20 };

test('the same layer bridges gaps, splits on wrap and retargets from the actual in-flight position', () => {
  const f = fixture();
  const a = f.target(first), b = f.target(
    { ...second, width: 80 }, { ...second, left: 132, width: 46 }, { ...second, top: 110 },
  );
  f.move(a, 'touch');
  assert.equal(f.animations.length, 0);
  f.move(a);
  const enter = f.animations[0];
  assert.equal(enter.duration, 0.14);
  enter.onUpdate(enter.to);
  assert.match(f.line(0), /translate\(20px,20px\);width:50px;height:20px/);
  f.move(null);
  assert.ok(f.gap());
  f.move(b);
  assert.equal(f.gap(), null);
  const glide = f.animations[1];
  assert.equal(glide.duration, 0.22);
  glide.onUpdate(0.5);
  assert.match(f.line(0), /translate\(30px,40px\);width:90px;height:22px/);
  assert.equal(f.layer.childElementCount, 2);
  assert.match(f.line(1), /translate\(30px,54px\)/);
  f.move(a);
  assert.ok(glide.stopped);
  f.animations[2].onUpdate(0.5);
  assert.match(f.line(0), /translate\(25px,30px\);width:70px/);
  f.animations[2].onUpdate(1);
  assert.equal(f.layer.childElementCount, 1);
  f.move(null);
  f.gap()();
  assert.equal(f.animations[3].duration, 0.18);
  assert.equal(f.animations[3].to, 0);
  f.dispose();
  assert.ok(f.animations[3].stopped);
  assert.deepEqual(Object.keys(f.events), []);
});

test('keyboard focus, streamed reflow, removal and touch respect reduced motion', () => {
  const f = fixture();
  f.reduced.matches = true;
  const rect = { ...first };
  const a = f.target(rect);
  f.focus(a);
  assert.equal(f.layer.style.opacity, '0.14');
  rect.top += 15;
  f.update(a);
  assert.match(f.line(0), /translate\(20px,35px\)/);
  a.removed = true;
  f.update(a);
  assert.equal(f.layer.style.opacity, '0');
  f.move(f.target(second));
  assert.match(f.line(0), /translate\(40px,60px\)/);
  f.move(a, 'touch');
  assert.equal(f.layer.style.opacity, '0');
  assert.equal(f.animations.length, 0);
  f.dispose();
});
