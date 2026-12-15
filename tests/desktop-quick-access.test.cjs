const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { readFileSync } = require('node:fs');
const { test } = require('node:test');
const vm = require('node:vm');
const { DEFAULT_SHORTCUT, readPaletteShortcut, registerQuickAccess } = require('../desktop/quick-access.cjs');
const { createForegroundWindow } = require('../desktop/foreground-window.cjs');

const fixture = (registered = true) => {
  const app = new EventEmitter();
  const contents = new EventEmitter();
  const ipcMain = new EventEmitter();
  const messages = [];
  const calls = [];
  const returns = [];
  let focused = false;
  let target = 'editor';
  let loading = false;
  let destroyed = false;
  let callback;
  let handler;
  contents.send = (channel, id) => { calls.push(channel); messages.push([channel, id]); };
  contents.isLoadingMainFrame = () => loading;
  const window = Object.assign(new EventEmitter(), {
    webContents: contents, isMinimized: () => true, isDestroyed: () => destroyed,
    isFocused: () => focused,
    restore: () => calls.push('restore'), show: () => calls.push('show'),
    focus: () => { focused = true; calls.push('focus'); },
  });
  ipcMain.handle = (channel, fn) => { handler = fn; };
  ipcMain.removeHandler = channel => calls.push(`remove:${channel}`);
  registerQuickAccess({
    app, getWindow: () => window,
    foreground: { capture: () => target, restore: value => { returns.push(value); focused = false; } },
    globalShortcut: {
      register: (shortcut, fn) => { assert.equal(shortcut, DEFAULT_SHORTCUT); callback = fn; return registered; },
      unregister: shortcut => calls.push(`unregister:${shortcut}`),
    },
    ipcMain,
  });
  return {
    app, contents, calls, messages, returns, ipcMain, fire: () => callback(), config: sender => handler({ sender }),
    setLoading: value => { loading = value; }, destroy: () => { destroyed = true; },
    switchTo: name => { target = name; focused = false; window.emit('blur'); },
    focus: window.focus, closed: (id, sender = contents) => ipcMain.emit('quick-access:closed', { sender }, id),
  };
};

test('the desktop shortcut restores and focuses CyberFish before opening its palette', () => {
  const f = fixture(); f.fire();
  assert.deepEqual(f.calls, ['restore', 'show', 'focus', 'quick-access:open']);
  assert.equal(f.config(f.contents).available, true);
  assert.throws(() => f.config({}), /Unknown quick-access sender/);
});

test('a shortcut during page load waits for the renderer and ignores destroyed windows', () => {
  const f = fixture(); f.setLoading(true); f.fire();
  assert.ok(!f.calls.includes('quick-access:open'));
  f.contents.emit('did-finish-load');
  assert.equal(f.calls.at(-1), 'quick-access:open');
  const before = f.calls.length; f.destroy(); f.fire();
  assert.equal(f.calls.length, before);
});

test('only this app’s shortcut and IPC handler are removed on quit', () => {
  const f = fixture(); f.app.emit('will-quit');
  assert.equal(f.ipcMain.listenerCount('quick-access:closed'), 0);
  assert.deepEqual(f.calls, [`unregister:${DEFAULT_SHORTCUT}`, 'remove:quick-access:shortcut']);
});

test('an occupied shortcut reports unavailable without blocking the desktop app', () => {
  const warnings = [];
  const warn = console.warn;
  console.warn = (...args) => warnings.push(args);
  try {
    const f = fixture(false);
    assert.equal(f.config(f.contents).available, false);
    assert.equal(warnings.length, 1);
    f.app.emit('will-quit');
    assert.deepEqual(f.calls, ['remove:quick-access:shortcut']);
  } finally { console.warn = warn; }
});

test('the isolated preload buffers early requests and exposes no IPC event or arbitrary channel', () => {
  const bridges = {};
  const ipc = new EventEmitter(); ipc.invoke = async channel => channel;
  vm.runInNewContext(readFileSync(require.resolve('../desktop/preload.cjs'), 'utf8'), {
    require: () => ({ contextBridge: { exposeInMainWorld: (name, api) => { bridges[name] = api; } }, ipcRenderer: ipc }),
  });
  assert.deepEqual(Object.keys(bridges).sort(), ['cybercat', 'cyberfishDesktop']);
  const bridge = bridges.cyberfishDesktop;
  assert.equal(bridges.cybercat, bridge);
  ipc.emit('quick-access:open', { secret: 'not exposed' });
  const args = []; const unsubscribe = bridge.quickAccess.onOpen((...value) => args.push(value));
  assert.deepEqual(args, [[]]);
  ipc.emit('quick-access:open', { secret: 'not exposed' });
  assert.deepEqual(args, [[], []]);
  unsubscribe();
  ipc.emit('quick-access:open');
  assert.equal(args.length, 2);
  assert.deepEqual(Object.keys(bridge.quickAccess).sort(), ['getShortcut', 'notifyClosed', 'onOpen']);
});

test('a second press returns to the captured window once, a new invocation captures afresh', () => {
  const f = fixture();
  f.fire(); f.fire();
  f.switchTo('browser');
  f.fire(); f.fire();
  assert.deepEqual(f.messages, [
    ['quick-access:open', 1], ['quick-access:close', 1],
    ['quick-access:open', 2], ['quick-access:close', 2],
  ]);
  assert.deepEqual(f.returns, ['editor', 'browser']);
});

test('in-app invocations and normal dismissal never return to an external app', () => {
  const f = fixture();
  f.fire(); f.closed(1);
  f.fire(); f.fire();
  assert.deepEqual(f.messages, [['quick-access:open', 1], ['quick-access:open', 2], ['quick-access:close', 2]]);
  assert.deepEqual(f.returns, []);
});

test('blur abandons the old target and late or foreign dismissal cannot cancel a newer session', () => {
  const f = fixture();
  f.fire(); f.switchTo('browser'); f.fire();
  f.closed(1); f.closed(2, {}); f.fire();
  assert.deepEqual(f.returns, ['browser']);
  f.fire(); f.switchTo('editor'); f.focus(); f.fire(); f.fire();
  assert.deepEqual(f.returns, ['browser']);
});

test('a cancelled load cannot reopen the palette, and reload discards the target', () => {
  const f = fixture();
  f.setLoading(true); f.fire(); f.fire(); f.contents.emit('did-finish-load');
  assert.deepEqual(f.messages, []);
  assert.deepEqual(f.returns, ['editor']);
  f.setLoading(false); f.fire(); f.contents.emit('did-navigate'); f.fire();
  assert.deepEqual(f.messages, [['quick-access:open', 2], ['quick-access:open', 3]]);
  assert.deepEqual(f.returns, ['editor']);
});

test('preload cancels pending opens, ignores stale closes and reports local dismissal once', () => {
  const ipc = new EventEmitter();
  const calls = [];
  let api;
  ipc.send = (...args) => calls.push(args);
  vm.runInNewContext(readFileSync(require.resolve('../desktop/preload.cjs'), 'utf8'), {
    require: () => ({ contextBridge: { exposeInMainWorld: (_, bridge) => { api = bridge.quickAccess; } }, ipcRenderer: ipc }),
  });
  ipc.emit('quick-access:open', {}, 1); ipc.emit('quick-access:close', {}, 1);
  api.onOpen(() => calls.push('open'), () => { calls.push('close'); api.notifyClosed(); });
  ipc.emit('quick-access:open', {}, 2); ipc.emit('quick-access:close', {}, 1);
  api.notifyClosed(); api.notifyClosed();
  ipc.emit('quick-access:open', {}, 3); ipc.emit('quick-access:close', {}, 3);
  assert.deepEqual(calls, ['open', ['quick-access:closed', 2], 'open', 'close']);
});

test('Windows checks exact owner and current foreground before attempting a single return', () => {
  const activated = [];
  const state = { foreground: 10, pid: 1001, thread: 23, visible: true, enabled: true, minimized: false };
  const functions = {
    GetForegroundWindow: () => state.foreground,
    GetWindowThreadProcessId: (_, pid) => { pid[0] = state.pid; return state.thread; },
    IsWindowVisible: () => state.visible, IsWindowEnabled: () => state.enabled, IsIconic: () => state.minimized,
    SetForegroundWindow: handle => activated.push(handle),
  };
  const adapter = createForegroundWindow({ func: signature => functions[signature.match(/(\w+)\(/)[1]] });
  const buffer = Buffer.alloc(8);
  buffer.writeBigUInt64LE(20n);
  const window = { getNativeWindowHandle: () => buffer };
  const target = adapter.capture();
  state.foreground = 20;
  for (const change of [{ pid: 0 }, { pid: 1002 }, { thread: 24 }, { visible: false }, { enabled: false },
    { minimized: true }, { foreground: 30 }, { foreground: 0 }]) {
    const original = { ...state };
    Object.assign(state, change);
    adapter.restore(target, window);
    Object.assign(state, original);
  }
  assert.deepEqual(activated, []);
  adapter.restore(target, window);
  assert.deepEqual(activated, [10]);
  state.pid = process.pid;
  assert.equal(adapter.capture(), undefined);
});

test('the CyberFish shortcut setting takes priority while existing CyberCat settings still work', () => {
  assert.equal(readPaletteShortcut({}), undefined);
  assert.equal(readPaletteShortcut({ CYBERCAT_PALETTE_SHORTCUT: ' Alt+Space ' }), 'Alt+Space');
  assert.equal(readPaletteShortcut({ CYBERFISH_PALETTE_SHORTCUT: ' Ctrl+Space ', CYBERCAT_PALETTE_SHORTCUT: 'Alt+Space' }), 'Ctrl+Space');
  assert.equal(readPaletteShortcut({ CYBERFISH_PALETTE_SHORTCUT: ' ', CYBERCAT_PALETTE_SHORTCUT: 'Alt+Space' }), 'Alt+Space');
});

test('the search palette keeps a transparent, clickable mask without changing the shared dialog', () => {
  const palette = readFileSync(require.resolve('../apps/web/src/app/features/quick-access/quick-access-palette.tsx'), 'utf8');
  assert.match(palette, /mask=\{\{ blur: false, closable: true \}\}/);
  assert.match(palette, /mask: 'bg-transparent!'/);
  assert.match(palette, /onCancel=\{close\}/);
});

test('Ctrl+K and desktop open focus the search input, and a rapid close cancels pending focus', () => {
  const { transformSync } = require('esbuild');
  const { createStore } = require('zustand/vanilla');
  const store = createStore(set => ({
    isOpen: false, open: () => set({ isOpen: true }), close: () => set({ isOpen: false }),
    setDesktopShortcut: () => {},
  }));
  const useQuickAccessStore = Object.assign(select => select(store.getState()), store);
  const dialogs = { getState: () => ({ close() {} }) };
  const frames = [], focused = [];
  let keyDown, open, close, cleanup;
  const source = readFileSync(require.resolve('../apps/web/src/app/features/quick-access/use-quick-access-shortcuts.ts'), 'utf8');
  const module = { exports: {} };
  vm.runInNewContext(transformSync(source, { loader: 'ts', format: 'cjs' }).code, {
    module, exports: module.exports,
    require: name => name === 'react' ? { useEffect: fn => { cleanup = fn(); } } : {
      useQuickAccessStore, useSettingsStore: dialogs, useShortcutReferenceStore: dialogs, usePetSyncStore: dialogs,
    },
    requestAnimationFrame: fn => frames.push(fn),
    document: { getElementById: id => ({ focus: () => focused.push(id) }) },
    window: {
      addEventListener: (_, fn) => { keyDown = fn; }, removeEventListener() {},
      cyberfishDesktop: { quickAccess: {
        onOpen: (show, hide) => { open = show; close = hide; },
        getShortcut: async () => ({ available: true, shortcut: DEFAULT_SHORTCUT }),
      } },
    },
  });
  module.exports.useQuickAccessShortcuts();
  keyDown({ key: 'k', ctrlKey: true, preventDefault() {} });
  frames.shift()();
  store.getState().close();
  open(); frames.shift()();
  close(); open(); close(); frames.shift()();
  assert.deepEqual(focused, ['quick-access-search', 'quick-access-search']);
  assert.equal(store.getState().isOpen, false);
  cleanup();
});
