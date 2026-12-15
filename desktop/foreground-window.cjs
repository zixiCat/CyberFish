// Keep HWNDs in the main process. Only the shortcut itself can request a return.
const createForegroundWindow = (user32) => {
  const foreground = user32.func('uintptr_t __stdcall GetForegroundWindow()');
  const owner = user32.func('uint32_t __stdcall GetWindowThreadProcessId(uintptr_t hwnd, _Out_ uint32_t *pid)');
  const visible = user32.func('int __stdcall IsWindowVisible(uintptr_t hwnd)');
  const enabled = user32.func('int __stdcall IsWindowEnabled(uintptr_t hwnd)');
  const minimized = user32.func('int __stdcall IsIconic(uintptr_t hwnd)');
  const activate = user32.func('int __stdcall SetForegroundWindow(uintptr_t hwnd)');

  const identify = (handle) => {
    if (!handle || !visible(handle) || !enabled(handle) || minimized(handle)) return;
    const pid = [0];
    const thread = owner(handle, pid);
    if (!thread || !pid[0] || pid[0] === process.pid) return;
    return { handle, thread, pid: pid[0] };
  };

  return {
    capture: () => identify(foreground()),
    restore: (target, window) => {
      // A closed window's handle can be reused. Leave hidden/minimized apps alone.
      const current = identify(target.handle);
      if (!current || current.thread !== target.thread || current.pid !== target.pid) return;
      const buffer = window.getNativeWindowHandle();
      const ownHandle = buffer.length === 8 ? buffer.readBigUInt64LE() : BigInt(buffer.readUInt32LE());
      if (BigInt(foreground()) === ownHandle) activate(target.handle);
    },
  };
};

const loadForegroundWindow = () => {
  if (process.platform !== 'win32') return;
  try {
    return createForegroundWindow(require('koffi').load('user32.dll'));
  } catch (error) {
    console.warn('CyberFish window return unavailable:', error.message);
  }
};

module.exports = { createForegroundWindow, loadForegroundWindow };
