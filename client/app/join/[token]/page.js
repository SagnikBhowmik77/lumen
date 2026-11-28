'use client';
import { use, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { Button, Logo, Splash } from '@/components/ui';

// Opening an invite link: see which room it is, then join it.
export default function JoinPage({ params }) {
  const { token } = use(params);
  const { user } = useAuth();
  const router = useRouter();
  const [invite, setInvite] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!user) return;
    api(`/api/rooms/invite/${encodeURIComponent(token)}`).then(setInvite).catch((err) => setError(err.message));
  }, [user, token]);

  async function join() {
    setBusy(true);
    try {
      await api(`/api/rooms/join/${encodeURIComponent(token)}`, { method: 'POST' });
      router.replace('/');
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  if (user === undefined) return <Splash />;
  return (
    <main className="grid min-h-screen place-items-center px-4">
      <div className="w-full max-w-sm rounded-2xl border border-line bg-surface-2 p-6 text-center shadow-sm">
        <Logo className="mb-4 text-xl" />
        {!user ? (
          <>
            <p className="mb-4 text-sm">You were invited to a group chat on Lumen. Log in or sign up first, then open the link again.</p>
            <div className="flex justify-center gap-2">
              <Link href="/login" className="rounded-lg border border-stone-300 px-3 py-2 text-sm dark:border-stone-700">Log in</Link>
              <Link href="/register" className="rounded-lg bg-lumen-500 px-3 py-2 text-sm font-medium text-stone-950">Sign up</Link>
            </div>
          </>
        ) : error ? (
          <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>
        ) : !invite ? (
          <p className="text-sm text-stone-500">Checking the invite…</p>
        ) : (
          <>
            <p className="text-sm text-stone-500">{invite.chat.owner} invited you to</p>
            <h1 className="my-2 text-lg font-semibold">{invite.chat.title}</h1>
            <p className="mb-4 text-xs text-stone-500">{invite.chat.memberCount} {invite.chat.memberCount === 1 ? 'person has' : 'people have'} joined so far</p>
            {invite.alreadyIn && <Button onClick={() => router.replace('/')}>Open Lumen</Button>}
            {!invite.alreadyIn && invite.full && <p className="text-sm text-red-600">This room is full.</p>}
            {!invite.alreadyIn && !invite.full && <Button disabled={busy} onClick={join}>{busy ? 'Joining…' : 'Join the room'}</Button>}
          </>
        )}
      </div>
    </main>
  );
}
