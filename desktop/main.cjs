const { app, BrowserWindow, dialog, globalShortcut, ipcMain, Menu } = require('electron');
const path = require('node:path');
const { readPaletteShortcut, registerQuickAccess } = require('./quick-access.cjs');
const { loadForegroundWindow } = require('./foreground-window.cjs');
const { configureUserData, prepareWorkspace, loadWorkspaceEnvironment } = require('./workspace.cjs');
const { registerSettings } = require('./settings.cjs');

let server;
let isClosing = false;
let mainWindow;

const repoRoot = path.resolve(__dirname, '..');
app.setName('CyberFish');
configureUserData(app);

const hasSingleInstanceLock = app.requestSingleInstanceLock();
if (!hasSingleInstanceLock) {
  app.quit();
}

const openWindow = (url) => {
  const window = new BrowserWindow({
    title: 'CyberFish',
    icon: path.join(app.getAppPath(), 'apps', 'web', 'dist', 'CyberFish.ico'),
    width: 1280,
    height: 850,
    minWidth: 660,
    minHeight: 600,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      preload: path.join(__dirname, 'preload.cjs'),
    },
  });
  mainWindow = window;

  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event, destination) => {
    if (new URL(destination).origin !== new URL(url).origin) {
      event.preventDefault();
    }
  });

  void window.loadURL(url);
};

const start = async () => {
  Menu.setApplicationMenu(null);
  const workspaceRoot = prepareWorkspace({
    isPackaged: app.isPackaged,
    repoRoot,
    userDataPath: app.getPath('userData'),
    resourcesPath: process.resourcesPath,
  });
  process.chdir(workspaceRoot);
  process.env.SCRIPTS_ROOT = workspaceRoot;

  loadWorkspaceEnvironment(workspaceRoot);

  const webRoot = app.isPackaged
    ? path.join(app.getAppPath(), 'apps', 'web', 'dist')
    : path.join(repoRoot, 'apps', 'web', 'dist');
  const { createServer } = require('../apps/service/dist/apps/service/src/server.js');
  server = createServer({ webRoot });
  const address = await server.listen({ host: '127.0.0.1', port: 0 });
  openWindow(address);
  registerQuickAccess({
    app, globalShortcut, ipcMain, getWindow: () => mainWindow,
    shortcut: readPaletteShortcut(),
    foreground: loadForegroundWindow(),
  });
  registerSettings({ app, ipcMain, getWindow: () => mainWindow });
};

if (hasSingleInstanceLock) {
  app.on('second-instance', () => {
    if (mainWindow?.isMinimized()) {
      mainWindow.restore();
    }
    mainWindow?.focus();
  });

  app.whenReady().then(start).catch((error) => {
    dialog.showErrorBox('CyberFish could not start', String(error?.stack ?? error));
    app.exit(1);
  });
}

app.on('window-all-closed', () => app.quit());

app.on('before-quit', (event) => {
  if (!server || isClosing) {
    return;
  }

  event.preventDefault();
  isClosing = true;
  void server.close().finally(() => app.quit());
});
