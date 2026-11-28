// Diya type: Geist for Latin text and code (one family: sans + mono), Noto Sans for Bengali and
// Devanagari. The Noto faces load only when those characters appear (unicode-range) and are drawn
// 10% larger: Indic scripts at the same nominal size look smaller and denser than Latin.
// Phase Z1: Indic text has its own size (Settings → Appearance). Each size is the same font file with
// a different size-adjust, so nothing extra downloads; globals.css picks one by html[data-indic-size].
// (next/font reads these options at build time, so each call is written out in full.)
import localFont from 'next/font/local';
import { GeistSans } from 'geist/font/sans';
import { GeistMono } from 'geist/font/mono';

export const bengali = localFont({
  src: '../node_modules/@fontsource-variable/noto-sans-bengali/files/noto-sans-bengali-bengali-wght-normal.woff2',
  variable: '--font-bengali', weight: '100 900', display: 'swap', preload: false,
  declarations: [{ prop: 'size-adjust', value: '110%' }, { prop: 'unicode-range', value: 'U+0951-0952, U+0964-0965, U+0980-09FE, U+1CD0-1CF9, U+200C-200D, U+20B9, U+25CC, U+A8F1' }],
});
const bengaliSm = localFont({
  src: '../node_modules/@fontsource-variable/noto-sans-bengali/files/noto-sans-bengali-bengali-wght-normal.woff2',
  variable: '--font-bengali-sm', weight: '100 900', display: 'swap', preload: false,
  declarations: [{ prop: 'size-adjust', value: '100%' }, { prop: 'unicode-range', value: 'U+0951-0952, U+0964-0965, U+0980-09FE, U+1CD0-1CF9, U+200C-200D, U+20B9, U+25CC, U+A8F1' }],
});
const bengaliLg = localFont({
  src: '../node_modules/@fontsource-variable/noto-sans-bengali/files/noto-sans-bengali-bengali-wght-normal.woff2',
  variable: '--font-bengali-lg', weight: '100 900', display: 'swap', preload: false,
  declarations: [{ prop: 'size-adjust', value: '125%' }, { prop: 'unicode-range', value: 'U+0951-0952, U+0964-0965, U+0980-09FE, U+1CD0-1CF9, U+200C-200D, U+20B9, U+25CC, U+A8F1' }],
});
const bengaliXl = localFont({
  src: '../node_modules/@fontsource-variable/noto-sans-bengali/files/noto-sans-bengali-bengali-wght-normal.woff2',
  variable: '--font-bengali-xl', weight: '100 900', display: 'swap', preload: false,
  declarations: [{ prop: 'size-adjust', value: '140%' }, { prop: 'unicode-range', value: 'U+0951-0952, U+0964-0965, U+0980-09FE, U+1CD0-1CF9, U+200C-200D, U+20B9, U+25CC, U+A8F1' }],
});

export const devanagari = localFont({
  src: '../node_modules/@fontsource-variable/noto-sans-devanagari/files/noto-sans-devanagari-devanagari-wght-normal.woff2',
  variable: '--font-devanagari', weight: '100 900', display: 'swap', preload: false,
  declarations: [{ prop: 'size-adjust', value: '110%' }, { prop: 'unicode-range', value: 'U+0900-097F, U+1CD0-1CF9, U+200C-200D, U+20A8, U+20B9, U+20F0, U+25CC, U+A830-A839, U+A8E0-A8FF, U+11B00-11B09' }],
});
const devanagariSm = localFont({
  src: '../node_modules/@fontsource-variable/noto-sans-devanagari/files/noto-sans-devanagari-devanagari-wght-normal.woff2',
  variable: '--font-devanagari-sm', weight: '100 900', display: 'swap', preload: false,
  declarations: [{ prop: 'size-adjust', value: '100%' }, { prop: 'unicode-range', value: 'U+0900-097F, U+1CD0-1CF9, U+200C-200D, U+20A8, U+20B9, U+20F0, U+25CC, U+A830-A839, U+A8E0-A8FF, U+11B00-11B09' }],
});
const devanagariLg = localFont({
  src: '../node_modules/@fontsource-variable/noto-sans-devanagari/files/noto-sans-devanagari-devanagari-wght-normal.woff2',
  variable: '--font-devanagari-lg', weight: '100 900', display: 'swap', preload: false,
  declarations: [{ prop: 'size-adjust', value: '125%' }, { prop: 'unicode-range', value: 'U+0900-097F, U+1CD0-1CF9, U+200C-200D, U+20A8, U+20B9, U+20F0, U+25CC, U+A830-A839, U+A8E0-A8FF, U+11B00-11B09' }],
});
const devanagariXl = localFont({
  src: '../node_modules/@fontsource-variable/noto-sans-devanagari/files/noto-sans-devanagari-devanagari-wght-normal.woff2',
  variable: '--font-devanagari-xl', weight: '100 900', display: 'swap', preload: false,
  declarations: [{ prop: 'size-adjust', value: '140%' }, { prop: 'unicode-range', value: 'U+0900-097F, U+1CD0-1CF9, U+200C-200D, U+20A8, U+20B9, U+20F0, U+25CC, U+A830-A839, U+A8E0-A8FF, U+11B00-11B09' }],
});

export const fontVariables = [GeistSans.variable, GeistMono.variable, bengali.variable, devanagari.variable,
  bengaliSm.variable, bengaliLg.variable, bengaliXl.variable, devanagariSm.variable, devanagariLg.variable, devanagariXl.variable].join(' ');
