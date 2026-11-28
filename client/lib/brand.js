'use client';
// Phase Z2: the app's name, logo and main colour from Admin → Settings & content (white-labelling).
// SiteProvider puts /api/site's branding here; Logo and the colour ramp read it.
import { useSyncExternalStore } from 'react';

let brand = { appName: 'Lumen', color: null, logoUrl: null };
const listeners = new Set();
export function setBrand(b) {
  const next = { appName: b?.appName || 'Lumen', color: b?.color || null, logoUrl: b?.logoUrl || null };
  if (next.appName === brand.appName && next.color === brand.color && next.logoUrl === brand.logoUrl) return;
  brand = next;
  applyBrandColor(brand.color);
  for (const l of listeners) l();
}
export const useBrand = () => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => brand, () => brand);

// A full 50–800 ramp from one colour: lighter steps mix with white, darker with black. Applied only
// while the person uses the default accent (their own choice and festival themes win).
const STEPS = { 50: [0.92, 1], 100: [0.84, 1], 200: [0.68, 1], 300: [0.48, 1], 400: [0.24, 1], 500: [0, 1], 600: [0.14, 0], 700: [0.3, 0], 800: [0.44, 0] };
export function rampFrom(hex) {
  const n = parseInt(hex.slice(1), 16);
  const rgb = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  return Object.fromEntries(Object.entries(STEPS).map(([k, [t, toWhite]]) => [k, rgb.map((c) => Math.round(c + ((toWhite ? 255 : 0) - c) * t)).join(' ')]));
}
function applyBrandColor(hex) {
  if (typeof document === 'undefined') return;
  let style = document.getElementById('lumen-brand-color');
  if (!hex) { style?.remove(); return; }
  if (!style) { style = document.createElement('style'); style.id = 'lumen-brand-color'; document.head.append(style); }
  const ramp = rampFrom(hex);
  style.textContent = `html[data-accent="amber"]:not([data-season]) { ${Object.entries(ramp).map(([k, v]) => `--lumen-${k}: ${v};`).join(' ')} }`;
}
