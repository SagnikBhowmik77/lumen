# Lumen for the desktop (Electron)

Lumen in its own window, with a tray icon (Open, New chat, Saved, Quit), a global shortcut
**Ctrl+Shift+Space** for a new chat, one instance only, links to other sites opening in your browser,
and an offline page that retries by itself.

```
cd desktop
npm install
set LUMEN_APP_URL=https://your-lumen-app.example.com   (default http://localhost:5230)
npm start
```

## On this PC
Windows **Smart App Control** blocks `electron.exe` here because Electron's binary is not code-signed
("An Application Control policy has blocked this file"), so the app has not been run on this machine.
It runs on any PC without Smart App Control. To ship it to others, sign it with a code-signing
certificate (a paid certificate is needed for that; not done).

The desktop app that works on this PC today needs no download: open Lumen in Chrome or Edge and
choose **Install Lumen** (address bar or menu). It gets its own window, taskbar icon, Start menu
entry, and right-click shortcuts for New chat and Saved messages.

`npm install` may not fetch the Electron binary here either (its unzip helper is a native module that
Smart App Control also blocks). Then download `electron-v45.3.2-win32-x64.zip` from Electron's GitHub
release, check it against `SHASUMS256.txt`, unpack it into `node_modules/electron/dist`, and write
`electron.exe` into `node_modules/electron/path.txt`.
