'use client';
// Phase T: low-data mode. On when the person chooses it, or ("auto") when the phone asks to save
// data or the connection is slow (2G / 3G). Then pictures in chats load only when tapped and the
// chat wallpaper is dropped; with "on", replies are also kept short (the server does that part).
import { useSyncExternalStore } from 'react';

let setting = 'auto';
let on = false;
const listeners = new Set();

function connection() {
  return typeof navigator === 'undefined' ? null : navigator.connection ?? null;
}
function slowConnection() {
  const c = connection();
  return Boolean(c?.saveData) || ['slow-2g', '2g', '3g'].includes(c?.effectiveType);
}
function update() {
  const next = setting === 'on' || (setting === 'auto' && slowConnection());
  if (next === on) return;
  on = next;
  if (typeof document !== 'undefined') document.documentElement.classList.toggle('low-data', on);
  for (const fn of listeners) fn();
}

let watching = false;
// Called when the person's settings load or change.
export function applyLowData(value = 'auto') {
  setting = value;
  if (!watching && connection()?.addEventListener) {
    connection().addEventListener('change', update);
    watching = true;
  }
  update();
}

export const isLowData = () => on;
export function useLowData() {
  return useSyncExternalStore((fn) => { listeners.add(fn); return () => listeners.delete(fn); }, () => on, () => false);
}
// For Settings: what "auto" would do right now on this device.
export const connectionIsSlow = () => slowConnection();
