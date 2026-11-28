// Number, date and clock formats chosen in Settings (Phase Z1). AuthProvider keeps them current.
//   numbers: 'indian' → 1,00,000 (lakh / crore)   'international' → 100,000
//   clock:   '12' → 4:30 pm   '24' → 16:30
//   date:    'dmy' → 28/11/2026   'mdy' → 11/28/2026   'ymd' → 2026-11-28
let prefs = { numbers: 'indian', clock: '12', date: 'dmy' };

export function setFormatPrefs(p = {}) { prefs = { ...prefs, ...p }; }
export const formatPrefs = () => prefs;
export const numLocale = () => (prefs.numbers === 'international' ? 'en-US' : 'en-IN');
export const dateLocale = () => ({ dmy: 'en-IN', mdy: 'en-US', ymd: 'en-CA' })[prefs.date] ?? 'en-IN';
// Adds the chosen 12/24-hour clock to date/time options (ignored when no time is shown).
export const clockOpts = (o = {}) => ({ ...o, hourCycle: prefs.clock === '24' ? 'h23' : 'h12' });
export const fmtNum = (n, o) => Number(n).toLocaleString(numLocale(), o);
