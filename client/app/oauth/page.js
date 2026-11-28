'use client';
// Back from "Sign in with Google / GitHub": the server put a token (or a two-factor ticket, or an
// error) in the URL fragment, which never reaches any server log.
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth';
import { Button, Logo } from '@/components/ui';

export default function OAuthReturn() {
  const { acceptToken, twoFactor } = useAuth();
  const router = useRouter();
  const [ticket, setTicket] = useState(null);
  const [error, setError] = useState('');
  const [code, setCode] = useState('');
  useEffect(() => {
    const p = new URLSearchParams(window.location.hash.slice(1));
    window.history.replaceState(null, '', '/oauth');
    if (p.get('token')) acceptToken(p.get('token')).then(() => router.replace('/')).catch((err) => setError(err.message));
    else if (p.get('ticket')) setTicket(p.get('ticket'));
    else setError(p.get('error') || 'Sign-in did not finish. Try again.');
  }, [acceptToken, router]);
  async function submit(e) {
    e.preventDefault();
    try { await twoFactor(ticket, code); router.replace('/'); } catch (err) { setError(err.message); }
  }
  return (
    <main className="grid min-h-screen place-items-center px-4">
      <div className="w-full max-w-sm text-center">
        <Logo className="text-2xl" />
        {error && <p role="alert" className="mt-6 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950/50 dark:text-red-300">{error}</p>}
        {error && <Link href="/login" className="mt-3 inline-block text-sm underline">Back to log in</Link>}
        {!error && !ticket && <p className="mt-6 text-sm text-stone-500">Signing you in…</p>}
        {ticket && !error && (
          <form onSubmit={submit} className="mt-6 space-y-3 rounded-2xl border border-line bg-surface-2 p-6 text-left">
            <label className="block text-sm font-medium">Code from your authenticator app
              <input aria-label="Authenticator code" autoFocus inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value.trim())}
                className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 dark:border-stone-700 dark:bg-stone-950" />
            </label>
            <Button type="submit" className="w-full" disabled={code.length < 6}>Continue</Button>
          </form>
        )}
      </div>
    </main>
  );
}
