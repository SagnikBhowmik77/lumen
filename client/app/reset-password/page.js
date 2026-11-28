'use client';
// Phase Z3: set a new password from the emailed link (signs out every device).
import { Suspense, useEffect, useState } from 'react';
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
  const [password, setPassword] = useState('');
  const [state, setState] = useState({ busy: false, done: false, error: '' });
  async function submit(e) {
    e.preventDefault();
    setState({ busy: true, done: false, error: '' });
    try { await api('/api/auth/reset', { method: 'POST', body: { token, password } }); setState({ busy: false, done: true, error: '' }); } catch (err) { setState({ busy: false, done: false, error: err.message }); }
  }
  return (
    <Card title="Choose a new password">
      {state.done ? (
        <div role="status" className="space-y-4"><p className="text-ink-2">Your password has changed, and every device was signed out.</p><Link href="/login" className="font-medium text-lumen-700 underline dark:text-lumen-400">Log in with the new password</Link></div>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          {state.error && <p role="alert" className="rounded-lg border border-danger/25 bg-danger/10 px-3 py-2 text-sm text-danger">{state.error} <Link href="/forgot-password" className="underline">Get a new link</Link></p>}
          <Field label="New password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" minLength={8} hint="At least 8 characters." required />
          <Button type="submit" size="lg" loading={state.busy} disabled={!token} className="w-full">Save the new password</Button>
        </form>
      )}
    </Card>
  );
}

export default function Page() {
  return <Suspense fallback={<Card title="Choose a new password"><div className="skeleton h-10" /></Card>}><Inner /></Suspense>;
}
