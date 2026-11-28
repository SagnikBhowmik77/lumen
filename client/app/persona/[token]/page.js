'use client';
// A persona someone shared by link: anyone can look; signed-in people can add a copy to their list.
import { use, useEffect, useState } from 'react';
import Link from 'next/link';
import { API_URL, api } from '@/lib/api';
import { Logo } from '@/components/ui';

export default function SharedPersonaPage({ params }) {
  const { token } = use(params);
  const [persona, setPersona] = useState(null);
  const [error, setError] = useState('');
  const [signedIn, setSignedIn] = useState(false);
  const [added, setAdded] = useState(null);
  const [state, setState] = useState('');
  useEffect(() => {
    try { setSignedIn(Boolean(localStorage.getItem('lumen.token'))); } catch { /* private mode */ }
    fetch(`${API_URL}/api/personas/shared/${encodeURIComponent(token)}`)
      .then(async (res) => {
        const body = await res.json();
        if (!res.ok) throw new Error(body?.error?.message ?? 'This link does not work');
        setPersona(body.persona);
      })
      .catch((err) => setError(err.message === 'Failed to fetch' ? 'Cannot reach Lumen right now.' : err.message));
  }, [token]);
  useEffect(() => { if (persona) document.title = `${persona.name} · a Lumen persona`; }, [persona]);

  async function add() {
    setState('adding');
    try { setAdded((await api(`/api/personas/shared/${encodeURIComponent(token)}/copy`, { method: 'POST' })).persona); setState(''); } catch (err) { setState(err.message); }
  }

  return (
    <div className="mx-auto max-w-xl px-4 py-6">
      <div className="mb-6 flex items-center gap-3">
        <Link href="/"><Logo /></Link>
        {!signedIn && <Link href="/register" className="ml-auto rounded-lg bg-lumen-500 px-3 py-1.5 text-sm font-medium text-stone-950 hover:bg-lumen-400">Try Lumen</Link>}
      </div>
      {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">{error}</p>}
      {!persona && !error && <p className="text-sm text-stone-500">Loading…</p>}
      {persona && (
        <article aria-label="Shared persona" className="rounded-2xl border border-line bg-surface-2 p-5 shadow-sm">
          <p className="text-4xl">{persona.emoji}</p>
          <h1 className="mt-2 text-2xl font-semibold">{persona.name}</h1>
          <p className="text-sm text-stone-500">A persona shared by {persona.by} · {persona.tone} · {persona.category}</p>
          {persona.description && <p className="mt-3">{persona.description}</p>}
          {persona.instructions && (
            <div className="mt-3"><p className="text-xs font-medium uppercase tracking-wide text-stone-500">How it answers</p>
              <p className="mt-1 whitespace-pre-wrap rounded-lg bg-stone-50 p-3 text-sm dark:bg-stone-950">{persona.instructions}</p></div>
          )}
          <div className="mt-5">
            {added ? (
              <p role="status" className="text-emerald-700 dark:text-emerald-400">Added to your personas as {added.emoji} {added.name}. <Link href="/" className="underline">Open Lumen</Link></p>
            ) : signedIn ? (
              <button type="button" onClick={add} disabled={state === 'adding'} className="rounded-lg bg-lumen-500 px-4 py-2 font-medium text-stone-950 hover:bg-lumen-400 disabled:opacity-50">
                {state === 'adding' ? 'Adding…' : 'Add to my personas'}
              </button>
            ) : (
              <p className="text-sm"><Link href="/login" className="font-medium underline">Log in</Link> or <Link href="/register" className="font-medium underline">sign up</Link> to add this persona, then open this link again.</p>
            )}
            {state && state !== 'adding' && <p role="alert" className="mt-2 text-sm text-red-600">{state}</p>}
          </div>
        </article>
      )}
    </div>
  );
}
