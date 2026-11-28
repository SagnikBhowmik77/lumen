'use client';
// Phase Z3: the email confirmation link.
import { Suspense, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { api } from '@/lib/api';
import { Button, Field, Logo } from '@/components/ui';

function Card({ title, children }) {
  return (
    <main className="grid min-h-[100dvh] place-items-center bg-bg px-4 py-10 text-ink">
      <div className="w-full max-w-sm">
        <Link href="/" aria-label="Home"><Logo className="text-lg" /></Link>
        <h1 className="mt-8 text-2xl font-semibold tracking-tight">{title}</h1>
        <div className="mt-6">{children}</div>
      </div>
    </main>
  );
}

function Inner() {
  const token = useSearchParams().get('token') ?? '';
  const [state, setState] = useState('checking');
  const [error, setError] = useState('');
  // The link works once: never send it twice (React runs effects twice in development).
  const sent = useRef(false);
  useEffect(() => {
    if (sent.current) return;
    sent.current = true;
    if (!token) { setState('error'); setError('This link is missing its code.'); return; }
    api('/api/auth/verify-email', { method: 'POST', body: { token } }).then(() => setState('done')).catch((err) => { setState('error'); setError(err.message); });
  }, [token]);
  return (
    <Card title={state === 'done' ? 'Email confirmed' : state === 'error' ? 'That did not work' : 'Confirming your email'}>
      {state === 'checking' && <p role="status" className="text-ink-2">One moment…</p>}
      {state === 'done' && <div role="status" className="space-y-4"><p className="text-ink-2">Thank you. Your email is confirmed.</p><Link href="/" className="font-medium text-lumen-700 underline dark:text-lumen-400">Open Lumen</Link></div>}
      {state === 'error' && <p role="alert" className="text-danger">{error} You can send a new link from the banner in the app.</p>}
    </Card>
  );
}

export default function Page() {
  return <Suspense fallback={<Card title="Confirming your email"><div className="skeleton h-10" /></Card>}><Inner /></Suspense>;
}
