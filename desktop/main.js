// Lumen for the desktop (Electron). The web app in its own window, plus what a browser tab can't do:
// a tray icon, a global quick-ask shortcut (Ctrl+Shift+Space), one instance only, and a calm offline
// page when the server can't be reached. Settings: LUMEN_APP_URL (default http://localhost:5230).
const { app, BrowserWindow, Menu, Tray, globalShortcut, nativeImage, shell, session } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const APP_URL = (process.env.LUMEN_APP_URL || 'http://localhost:5230').replace(/\/+$/, '');
const APP_ORIGIN = new URL(APP_URL).origin;
const SHORTCUT = 'CommandOrControl+Shift+Space';
const statePath = () => path.join(app.getPath('userData'), 'window.json');

let win = null;
let tray = null;

function savedBounds() {
  try { return JSON.parse(fs.readFileSync(statePath(), 'utf8')); } catch { return { width: 1200, height: 800 }; }
}
function saveBounds() {
  if (!win || win.isMinimized() || win.isMaximized()) return;
  try { fs.writeFileSync(statePath(), JSON.stringify(win.getBounds())); } catch { /* not important */ }
}

async function load(url = APP_URL) {
  try {
    await win.loadURL(url);
  } catch {
    // Server asleep or no connection: a local page that retries by itself.
    await win.loadFile(path.join(__dirname, 'offline.html'), { query: { app: APP_URL } });
  }
}

function createWindow() {
  win = new BrowserWindow({
    ...savedBounds(),
    minWidth: 360,
    minHeight: 500,
    title: 'Lumen',
    icon: path.join(__dirname, 'assets', 'icon-512.png'),
    backgroundColor: '#141210',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: true,
    },
  });
  win.once('ready-to-show', () => win.show());
  win.on('resize', saveBounds);
  win.on('move', saveBounds);
  // Closing hides to the tray; "Quit" in the tray menu really quits.
  win.on('close', (e) => { if (!app.isQuitting) { e.preventDefault(); win.hide(); } });

  // Only Lumen's own pages open inside the app; every other link opens in the normal browser.
  const inside = (url) => { try { return new URL(url).origin === APP_ORIGIN || url.startsWith('file:'); } catch { return false; } };
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!inside(url)) { e.preventDefault(); if (/^https?:/.test(url)) shell.openExternal(url); }
  });
  load();
}

function show(url) {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
  if (url) load(url);
}

function createTray() {
  const icon = nativeImage.createFromPath(path.join(__dirname, 'assets', 'tray-small.png'));
  tray = new Tray(icon);
  tray.setToolTip('Lumen');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open Lumen', click: () => show() },
    { label: 'New chat', accelerator: SHORTCUT, click: () => show(`${APP_URL}/`) },
    { label: 'Saved messages', click: () => show(`${APP_URL}/saved`) },
    { type: 'separator' },
    { label: 'Open in browser', click: () => shell.openExternal(APP_URL) },
    { label: 'Quit Lumen', click: () => { app.isQuitting = true; app.quit(); } },
  ]));
  tray.on('click', () => (win?.isVisible() && win.isFocused() ? win.hide() : show()));
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => show());
  app.whenReady().then(() => {
    // The app asks for the microphone (voice) and notifications; allow those for Lumen only.
    session.defaultSession.setPermissionRequestHandler((wc, permission, done, details) => {
      const fromLumen = (details.requestingUrl || '').startsWith(APP_ORIGIN);
      done(fromLumen && ['media', 'notifications', 'clipboard-sanitized-write', 'fullscreen'].includes(permission));
    });
    createWindow();
    createTray();
    globalShortcut.register(SHORTCUT, () => show(`${APP_URL}/`));
  });
  app.on('before-quit', () => { app.isQuitting = true; });
  app.on('will-quit', () => globalShortcut.unregisterAll());
}
