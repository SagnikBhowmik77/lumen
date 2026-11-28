// Runs in the page before Lumen's own code, isolated from it. Lumen only needs to know it is inside
// the desktop app (e.g. to hide "Install app"); nothing else from Node is exposed.
const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('lumenDesktop', { platform: process.platform, version: '1.0.0' });
