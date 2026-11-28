/** @type {import('tailwindcss').Config} */
// Diya design tokens (see app/globals.css for the values, /design for the style guide).
// - stone-*: the warm-tinted neutrals, redefined as CSS variables so dark mode is designed on its
//   own (mid greys shift for contrast) and every existing screen picks the palette up.
// - lumen-*: the one accent (Diya saffron by default; people can still pick another accent, and
//   festival themes take it over for a few days).
// - bg / surface-1..3 / line / ink: semantic layers for new and redesigned screens.
const rgb = (name) => `rgb(var(--${name}) / <alpha-value>)`;
const ramp = (prefix, stops) => Object.fromEntries(stops.map((n) => [n, rgb(`${prefix}-${n}`)]));

module.exports = {
  content: ['./app/**/*.{js,jsx}', './components/**/*.{js,jsx}', './lib/**/*.{js,jsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        stone: ramp('stone', [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950]),
        lumen: ramp('lumen', [50, 100, 200, 300, 400, 500, 600, 700, 800]),
        bg: rgb('bg'),
        surface: { 1: rgb('surface-1'), 2: rgb('surface-2'), 3: rgb('surface-3') },
        ink: { DEFAULT: rgb('ink'), 2: rgb('ink-2'), 3: rgb('ink-3') },
        line: { DEFAULT: 'rgb(var(--line) / var(--line-a))', strong: 'rgb(var(--line) / var(--line-a-strong))' },
        success: rgb('success'), warning: rgb('warning'), danger: rgb('danger'), info: rgb('info'),
      },
      fontFamily: {
        sans: ['var(--font-geist-sans)', 'var(--font-bengali)', 'var(--font-devanagari)', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        mono: ['var(--font-geist-mono)', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
      fontSize: {
        // Type scale additions. Large headings are set tight.
        '2xs': ['0.6875rem', { lineHeight: '1rem' }],
        display: ['3.5rem', { lineHeight: '1.05', letterSpacing: '-0.035em' }],
        'display-sm': ['2.5rem', { lineHeight: '1.1', letterSpacing: '-0.03em' }],
      },
      borderRadius: { sm: '6px', DEFAULT: '8px', md: '10px', lg: '12px', xl: '16px', '2xl': '20px', '3xl': '28px' },
      boxShadow: {
        // Soft, warm, layered: never a heavy dark drop.
        xs: '0 1px 2px rgb(var(--shadow) / 0.06)',
        sm: '0 1px 2px rgb(var(--shadow) / 0.06), 0 2px 6px rgb(var(--shadow) / 0.05)',
        md: '0 2px 4px rgb(var(--shadow) / 0.05), 0 8px 20px rgb(var(--shadow) / 0.08)',
        lg: '0 4px 8px rgb(var(--shadow) / 0.06), 0 18px 44px rgb(var(--shadow) / 0.14)',
        glow: '0 0 0 1px rgb(var(--lumen-500) / 0.25), 0 8px 30px rgb(var(--lumen-500) / 0.18)',
        ring: '0 0 0 3px rgb(var(--lumen-500) / 0.35)',
      },
      transitionTimingFunction: { out: 'cubic-bezier(0.22, 1, 0.36, 1)', spring: 'cubic-bezier(0.34, 1.56, 0.64, 1)', 'in-out': 'cubic-bezier(0.65, 0, 0.35, 1)' },
      transitionDuration: { fast: '120ms', base: '200ms', slow: '320ms' },
      backdropBlur: { glass: '14px' },
      maxWidth: { prose: '70ch' },
      keyframes: {
        'fade-up': { from: { opacity: '0', transform: 'translateY(6px)' }, to: { opacity: '1', transform: 'none' } },
        'fade-in': { from: { opacity: '0' }, to: { opacity: '1' } },
        shimmer: { from: { backgroundPosition: '200% 0' }, to: { backgroundPosition: '-200% 0' } },
        'word-in': { from: { opacity: '0', filter: 'blur(4px)' }, to: { opacity: '1', filter: 'blur(0)' } },
      },
      animation: {
        'fade-up': 'fade-up 320ms cubic-bezier(0.22, 1, 0.36, 1) both',
        'fade-in': 'fade-in 200ms ease-out both',
        shimmer: 'shimmer 1.6s linear infinite',
        'word-in': 'word-in 360ms cubic-bezier(0.22, 1, 0.36, 1) both',
      },
    },
  },
  plugins: [],
};
