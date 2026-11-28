'use client';
// Phase Z3: ask for a password reset link by email.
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
  const [email, setEmail] = useState('');
  const [state, setState] = useState({ busy: false, done: false, error: '' });
  async function submit(e) {
    e.preventDefault();
    setState({ busy: true, done: false, error: '' });
    try { await api('/api/auth/forgot', { method: 'POST', body: { email } }); setState({ busy: false, done: true, error: '' }); } catch (err) { setState({ busy: false, done: false, error: err.message }); }
  }
  return (
    <Card title="Forgot your password?">
      {state.done ? (
        <p role="status" className="text-ink-2">If {email} has an account, we have sent a link to reset the password. It works for 30 minutes. Check your spam folder too.</p>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <p className="text-sm text-ink-2">Enter your account's email and we will send you a link to choose a new password.</p>
          {state.error && <p role="alert" className="rounded-lg border border-danger/25 bg-danger/10 px-3 py-2 text-sm text-danger">{state.error}</p>}
          <Field label="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
          <Button type="submit" size="lg" loading={state.busy} className="w-full">Send the link</Button>
        </form>
      )}
      <p className="mt-6 text-sm"><Link href="/login" className="text-lumen-700 underline dark:text-lumen-400">Back to log in</Link></p>
    </Card>
  );
}

export default function Page() {
  return <Suspense fallback={<Card title="Forgot your password?"><div className="skeleton h-10" /></Card>}><Inner /></Suspense>;
}
