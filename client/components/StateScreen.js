'use client';
// Full-page designed states (404, error, maintenance, offline): one layout, a small diya drawing,
// plain words about what happened and what to do next.
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { WifiOff } from 'lucide-react';
import { Logo, cn } from './ui';

// A diya (clay lamp). lit = flame on and flickering; otherwise a thin curl of smoke.
export function DiyaArt({ lit = true, size = 120, className = '' }) {
  return (
    <svg viewBox="0 0 120 120" width={size} height={size} aria-hidden className={cn('diya-art', className)}>
      <defs>
        <radialGradient id="diya-glow" cx="50%" cy="40%" r="50%"><stop offset="0%" stopColor="rgb(var(--lumen-400))" stopOpacity="0.45" /><stop offset="100%" stopColor="rgb(var(--lumen-400))" stopOpacity="0" /></radialGradient>
        <linearGradient id="diya-clay" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#C8643B" /><stop offset="100%" stopColor="#8E3B1F" /></linearGradient>
        <linearGradient id="diya-flame" x1="0" y1="1" x2="0" y2="0"><stop offset="0%" stopColor="#F59E0B" /><stop offset="70%" stopColor="#FCD34D" /><stop offset="100%" stopColor="#FFF7D6" /></linearGradient>
      </defs>
      {lit && <circle cx="60" cy="46" r="44" fill="url(#diya-glow)" className="diya-halo" />}
      {lit ? (
        <path className="diya-flame" d="M60 22c6 10 10 17 10 24a10 10 0 0 1-20 0c0-7 4-14 10-24Z" fill="url(#diya-flame)" />
      ) : (
        <path className="diya-smoke" d="M60 56c-4-5 4-8 0-13s4-8 0-13" fill="none" stroke="rgb(var(--ink-3))" strokeWidth="2" strokeLinecap="round" opacity="0.6" />
      )}
      <path d="M22 62h76c-2 18-18 30-38 30S24 80 22 62Z" fill="url(#diya-clay)" />
      <path d="M22 62h76" stroke="#E08A5C" strokeWidth="3" strokeLinecap="round" />
      <path d="M40 74c6 4 14 6 20 6s14-2 20-6" fill="none" stroke="#F2B48C" strokeWidth="2" strokeLinecap="round" opacity="0.7" />
      <ellipse cx="60" cy="96" rx="26" ry="3" fill="rgb(var(--ink))" opacity="0.08" />
    </svg>
  );
}

export default function StateScreen({ code, title, body, children, lit = true, art }) {
  return (
    <main className="flex min-h-[100dvh] flex-col bg-bg px-4 py-6 text-ink sm:px-8">
      <Link href="/" aria-label="Lumen home" className="w-fit"><Logo className="text-lg" /></Link>
      <div className="mx-auto flex w-full max-w-md flex-1 flex-col items-start justify-center py-12">
        {art ?? <DiyaArt lit={lit} />}
        {code && <p className="tabular mt-6 text-sm font-medium text-lumen-700 dark:text-lumen-400">{code}</p>}
        <h1 className="mt-2 text-[1.75rem] font-semibold leading-tight tracking-[-0.025em] sm:text-display-sm">{title}</h1>
        {body && <p className="mt-3 text-ink-2">{body}</p>}
        {children && <div className="mt-8 flex flex-wrap gap-3">{children}</div>}
      </div>
    </main>
  );
}

export const primaryAction = 'inline-flex h-11 items-center gap-2 rounded-xl bg-lumen-500 px-5 text-sm font-semibold text-stone-950 shadow-sm transition hover:bg-lumen-400 focus-visible:outline-none focus-visible:shadow-ring';
export const secondaryAction = 'inline-flex h-11 items-center gap-2 rounded-xl border border-line px-5 text-sm font-medium text-ink-2 transition hover:border-line-strong hover:text-ink';

// A strip at the bottom of the screen while the device is offline (live socket reconnects by itself).
export function OfflineBar() {
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    const read = () => setOffline(!navigator.onLine);
    read();
    window.addEventListener('online', read);
    window.addEventListener('offline', read);
    return () => { window.removeEventListener('online', read); window.removeEventListener('offline', read); };
  }, []);
  if (!offline) return null;
  return (
    <div role="status" className="pointer-events-none fixed inset-x-0 bottom-[max(1rem,env(safe-area-inset-bottom))] z-[70] flex justify-center px-4">
      <p className="pointer-events-auto flex animate-fade-up items-center gap-2 rounded-full border border-line bg-surface-3 px-4 py-2 text-sm text-ink shadow-lg">
        <WifiOff aria-hidden className="h-4 w-4 text-warning" />You are offline. Lumen will reconnect when your connection is back.
      </p>
    </div>
  );
}
