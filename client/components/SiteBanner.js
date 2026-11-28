'use client';
import { X as XClose } from 'lucide-react';
import { AlertTriangle, Megaphone, PartyPopper } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Logo } from './ui';
import StateScreen, { primaryAction, secondaryAction } from './StateScreen';

const KEY = 'lumen.banner.closed';
const STYLES = {
  info: 'bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-100',
  warning: 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-100',
  success: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100',
};

// The admin's announcement. Closing it hides this one; a new announcement shows again.
export function Banner({ announcement }) {
  const [closed, setClosed] = useState(true);
  useEffect(() => {
    try { setClosed(localStorage.getItem(KEY) === String(announcement.version)); } catch { setClosed(false); }
  }, [announcement.version]);
  if (closed) return null;
  const close = () => {
    setClosed(true);
    try { localStorage.setItem(KEY, String(announcement.version)); } catch { /* private mode */ }
  };
  return (
    <div role="status" className={`flex items-center gap-3 px-4 py-2 text-sm ${STYLES[announcement.level] ?? STYLES.info}`}>
      {(() => { const I = announcement.level === 'warning' ? AlertTriangle : announcement.level === 'success' ? PartyPopper : Megaphone; return <I aria-hidden className="h-4 w-4 shrink-0" />; })()}
      <p className="min-w-0 flex-1">{announcement.text}</p>
      <button type="button" onClick={close} aria-label="Close announcement" className="rounded px-1.5 hover:bg-black/10"><XClose aria-hidden className="h-4 w-4" /></button>
    </div>
  );
}

export function MaintenanceScreen({ message, onRetry }) {
  return (
    <StateScreen code="Maintenance" title="Lumen is down for maintenance" lit={false}
      body={`${message || 'We are making things better. Please try again soon.'} Your chats are safe.`}>
      <button type="button" onClick={onRetry} className={primaryAction}>Try again</button>
      <a href="/status" className={secondaryAction}>Status page</a>
    </StateScreen>
  );
}
