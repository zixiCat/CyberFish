interface DesktopBridge {
  settings?: { restart: () => Promise<boolean> };
  quickAccess: {
    onOpen: (callback: () => void, close?: () => void) => () => void;
    notifyClosed?: () => void;
    getShortcut: () => Promise<{ shortcut: string; available: boolean }>;
  };
}

interface Window {
  cyberfishDesktop?: DesktopBridge;
  cybercat?: DesktopBridge;
}
