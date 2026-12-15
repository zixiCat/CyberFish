const { contextBridge, ipcRenderer } = require('electron');

const listeners = new Map();
let sessionId;
let pending = false;
ipcRenderer.on('quick-access:open', (_event, id) => {
  sessionId = id;
  if (!listeners.size) pending = true;
  for (const listener of listeners.keys()) listener();
});
ipcRenderer.on('quick-access:close', (_event, id) => {
  if (id !== sessionId) return;
  sessionId = undefined;
  pending = false;
  for (const close of listeners.values()) close?.();
});

const desktopBridge = {
  settings: {
    restart: () => ipcRenderer.invoke('settings:restart'),
  },
  quickAccess: {
    getShortcut: () => ipcRenderer.invoke('quick-access:shortcut'),
    notifyClosed: () => {
      if (sessionId === undefined) return;
      ipcRenderer.send('quick-access:closed', sessionId);
      sessionId = undefined;
    },
    onOpen: (callback, close) => {
      listeners.set(callback, close);
      if (pending) {
        pending = false;
        callback();
      }
      return () => listeners.delete(callback);
    },
  },
};

contextBridge.exposeInMainWorld('cyberfishDesktop', desktopBridge);
// Keep older renderer builds usable during an upgrade.
contextBridge.exposeInMainWorld('cybercat', desktopBridge);
