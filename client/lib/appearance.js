import { specialMode } from './special';
// Phase M: how Lumen looks and reads. Accent colour, seasonal (festival) themes, font size, a
// dyslexia-friendly font, high contrast, reduced motion and large touch targets are applied to
// <html> as attributes and classes; CSS (globals.css) does the rest. Saved in localStorage too,
// so the next page load shows the right look before React starts.

// Festivals. Dates: fixed-date occasions every year; festivals that follow the lunar calendar only
// where several calendars agree (checked November 2026) — keep this list up to date each year.
// Anyone can also pick any festival theme by hand in Settings → Appearance.
export const SEASONS = {
  durga: { name: 'Durga Puja', emoji: '🪷', greeting: 'Shubho Pujo!' },
  diwali: { name: 'Diwali', emoji: '🪔', greeting: 'Shubh Deepavali!' },
  eid: { name: 'Eid', emoji: '🌙', greeting: 'Eid Mubarak!' },
  holi: { name: 'Holi', emoji: '🎨', greeting: 'Happy Holi!' },
  christmas: { name: 'Christmas', emoji: '🎄', greeting: 'Merry Christmas!' },
  newyear: { name: 'New Year', emoji: '🎆', greeting: 'Happy New Year!' },
  boishakh: { name: 'Pohela Boishakh', emoji: '🌼', greeting: 'Shubho Noboborsho!' },
  independence: { name: 'Independence Day', emoji: '🎆', greeting: 'Happy Independence Day!' },
  republic: { name: 'Republic Day', emoji: '🎖️', greeting: 'Happy Republic Day!' },
  saraswati: { name: 'Saraswati Puja', emoji: '📚', greeting: 'Saraswati Pujor shubhechha!' },
};
const FIXED = [
  ['newyear', '12-31', '01-01'], ['republic', '01-26', '01-26'], ['boishakh', '04-14', '04-15'],
  ['independence', '08-15', '08-15'], ['christmas', '12-24', '12-26'],
];
const DATED = [
  ['saraswati', '2027-02-11', '2027-02-11'], ['eid', '2027-03-09', '2027-03-11'], ['holi', '2027-03-21', '2027-03-22'],
  ['diwali', '2027-10-28', '2027-10-30'],
];

// The festival today (India time), or null.
export function seasonOn(date = new Date()) {
  const ist = new Date(date.getTime() + 5.5 * 3600_000).toISOString().slice(0, 10);
  const md = ist.slice(5);
  for (const [key, from, to] of DATED) if (ist >= from && ist <= to) return key;
  for (const [key, from, to] of FIXED) {
    if (from <= to ? md >= from && md <= to : md >= from || md <= to) return key;
  }
  return null;
}

export function seasonFor(setting = 'auto', date = new Date()) {
  if (setting === 'off') return null;
  if (setting === 'auto') return seasonOn(date);
  return SEASONS[setting] ? setting : null;
}

export function prefersReducedMotion(setting = 'system') {
  if (setting === 'on') return true;
  if (setting === 'off') return false;
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

const FONT_SIZE = { sm: '14px', md: '16px', lg: '18px', xl: '20px' };

export function lookFrom(settings = {}) {
  const a = settings.appearance ?? {};
  const x = settings.accessibility ?? {};
  // Phase W: simple mode (elders) means the biggest text and large touch targets.
  const mode = specialMode(settings);
  return {
    accent: a.accent ?? 'amber',
    season: seasonFor(a.seasonal ?? 'auto'),
    fontSize: mode === 'elderly' ? 'xl' : a.fontSize ?? 'md',
    dyslexia: Boolean(a.dyslexiaFont),
    highContrast: Boolean(x.highContrast),
    reducedMotion: prefersReducedMotion(x.reducedMotion ?? 'system'),
    largeTouch: mode === 'elderly' || Boolean(x.largeTouch),
    mode: mode === 'off' ? '' : mode,
    // Phase Z1: chat layout, spacing, sidebar side, and the Indic font and its own size.
    layout: settings.chat?.layout ?? 'bubbles',
    density: settings.chat?.density ?? 'comfortable',
    sidebar: settings.chat?.sidebar ?? 'left',
    indicFont: a.indicFont ?? 'noto',
    indicSize: a.indicSize ?? 'md',
  };
}

export function applyLook(look) {
  const html = document.documentElement;
  html.dataset.accent = look.accent;
  if (look.season) html.dataset.season = look.season; else delete html.dataset.season;
  html.style.fontSize = FONT_SIZE[look.fontSize] ?? '';
  html.classList.toggle('dyslexic', look.dyslexia);
  html.classList.toggle('hc', look.highContrast);
  html.classList.toggle('reduce-motion', look.reducedMotion);
  html.classList.toggle('large-touch', look.largeTouch);
  if (look.mode) html.dataset.mode = look.mode; else delete html.dataset.mode;
  for (const k of ['layout', 'density', 'sidebar', 'indicFont', 'indicSize']) html.dataset[k] = look[k] ?? '';
  // Lexend: designed for easier reading; loaded only when chosen.
  if (look.dyslexia && !document.getElementById('lumen-readable-font')) {
    const link = Object.assign(document.createElement('link'), { id: 'lumen-readable-font', rel: 'stylesheet', href: 'https://fonts.googleapis.com/css2?family=Lexend:wght@400;600&display=swap' });
    document.head.append(link);
  }
  try { localStorage.setItem('lumen.look', JSON.stringify(look)); } catch { /* private mode */ }
}

export const applyAppearance = (settings) => applyLook(lookFrom(settings));

// Runs before React (layout.js), from the last saved look.
export const appearanceScript = `(function(){try{var l=JSON.parse(localStorage.getItem('lumen.look')||'null');if(!l)return;var h=document.documentElement;h.dataset.accent=l.accent;if(l.season)h.dataset.season=l.season;var f={sm:'14px',md:'16px',lg:'18px',xl:'20px'}[l.fontSize];if(f)h.style.fontSize=f;if(l.dyslexia)h.classList.add('dyslexic');if(l.highContrast)h.classList.add('hc');if(l.reducedMotion)h.classList.add('reduce-motion');if(l.largeTouch)h.classList.add('large-touch');if(l.mode)h.dataset.mode=l.mode;['layout','density','sidebar','indicFont','indicSize'].forEach(function(k){if(l[k])h.dataset[k]=l[k]})}catch(e){}})()`;

export const WALLPAPERS = [['none', 'None'], ['dawn', 'Dawn'], ['ocean', 'Ocean'], ['forest', 'Forest'], ['kantha', 'Kantha stitch'], ['dots', 'Dots'], ['custom', 'My photo']];
export const ACCENTS = [['amber', '#f59e0b'], ['teal', '#14b8a6'], ['violet', '#8b5cf6'], ['rose', '#f43f5e'], ['sky', '#0ea5e9'], ['emerald', '#10b981']];
