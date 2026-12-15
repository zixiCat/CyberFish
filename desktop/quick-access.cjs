const DEFAULT_SHORTCUT = 'CommandOrControl+Shift+Space';

const readPaletteShortcut = (env = process.env) =>
  env.CYBERFISH_PALETTE_SHORTCUT?.trim() || env.CYBERCAT_PALETTE_SHORTCUT?.trim() || undefined;

const registerQuickAccess = ({ app, globalShortcut, ipcMain, getWindow, shortcut = DEFAULT_SHORTCUT, foreground }) => {
  let sequence = 0;
  let session;
  const clear = () => {
    if (!session) return;
    const { window, contents, send } = session;
    session = undefined;
    window.off('blur', clear);
    window.off('closed', clear);
    contents.off('did-finish-load', send);
    contents.off('did-navigate', clear);
    contents.off('render-process-gone', clear);
  };
  const toggle = () => {
    const window = getWindow();
    if (!window || window.isDestroyed()) return clear();
    const contents = window.webContents;
    const previous = session;
    clear();
    if (previous?.window === window && window.isFocused()) {
      if (previous.sent) contents.send('quick-access:close', previous.id);
      if (previous.target) foreground.restore(previous.target, window);
      return;
    }

    const id = ++sequence;
    const target = window.isFocused() ? undefined : foreground?.capture();
    const send = () => {
      if (session?.id !== id || window.isDestroyed()) return;
      session.sent = true;
      contents.once('did-navigate', clear);
      contents.send('quick-access:open', id);
    };
    session = { window, contents, id, target, send, sent: false };
    window.once('blur', clear);
    window.once('closed', clear);
    contents.once('render-process-gone', clear);
    if (window.isMinimized()) window.restore();
    window.show();
    window.focus();
    if (contents.isLoadingMainFrame()) contents.once('did-finish-load', send);
    else send();
  };

  const onClosed = (event, id) => {
    if (session && event.sender === session.contents && id === session.id) clear();
  };
  ipcMain.on('quick-access:closed', onClosed);
  let available = false;
  try {
    available = globalShortcut.register(shortcut, toggle);
  } catch (error) {
    console.warn('CyberFish quick-access shortcut is invalid:', error.message);
  }
  if (!available) console.warn(`CyberFish could not register ${shortcut}. Use Ctrl+K inside the app.`);

  const displayShortcut = shortcut.replace(/CommandOrControl/gi, process.platform === 'darwin' ? 'Cmd' : 'Ctrl').replace(/Control/gi, 'Ctrl');
  ipcMain.handle('quick-access:shortcut', (event) => {
    if (event.sender !== getWindow()?.webContents) throw new Error('Unknown quick-access sender.');
    return { shortcut: displayShortcut, available };
  });
  app.once('will-quit', () => {
    clear();
    ipcMain.off('quick-access:closed', onClosed);
    if (available) globalShortcut.unregister(shortcut);
    ipcMain.removeHandler('quick-access:shortcut');
  });
};

module.exports = { DEFAULT_SHORTCUT, readPaletteShortcut, registerQuickAccess };
