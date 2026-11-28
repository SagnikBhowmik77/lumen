'use client';
// Phase Z3: a parent or guardian agrees to their child's (under 18) use of Lumen.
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
  const [child, setChild] = useState(null);
  const [state, setState] = useState('loading');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!token) { setState('error'); setError('This link is missing its code.'); return; }
    api(`/api/auth/parent-consent/${encodeURIComponent(token)}`).then((r) => { setChild(r.childName); setState('ask'); }).catch((err) => { setState('error'); setError(err.message); });
  }, [token]);
  async function agree() {
    setBusy(true);
    try { await api('/api/auth/parent-consent', { method: 'POST', body: { token } }); setState('done'); } catch (err) { setError(err.message); setState('error'); } finally { setBusy(false); }
  }
  return (
    <Card title="A parent's consent">
      {state === 'loading' && <p role="status" className="text-ink-2">One moment…</p>}
      {state === 'ask' && (
        <div className="space-y-4 text-sm">
          <p><b>{child}</b> signed up for Lumen, an AI chat assistant, and said they are under 18. They need your consent to use it.</p>
          <p className="text-ink-2">Please read the <Link href="/privacy" target="_blank" className="underline">privacy policy</Link> and <Link href="/terms" target="_blank" className="underline">terms</Link>. You can later link your own account to theirs (Settings → Family & class) to set a content filter and daily limit.</p>
          <Button size="lg" loading={busy} onClick={agree} className="w-full">I am their parent or guardian, and I agree</Button>
          <p className="text-xs text-ink-3">If you do not agree, close this page: the account stays locked.</p>
        </div>
      )}
      {state === 'done' && <p role="status" className="text-ink-2">Thank you. {child} can use Lumen now.</p>}
      {state === 'error' && <p role="alert" className="text-danger">{error}</p>}
    </Card>
  );
}

export default function Page() {
  return <Suspense fallback={<Card title="A parent's consent"><div className="skeleton h-10" /></Card>}><Inner /></Suspense>;
}
