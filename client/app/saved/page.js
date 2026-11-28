'use client';
import { dateLocale } from '@/lib/format';
import { X as XClose } from 'lucide-react';
// 🔖 Saved: every message the person bookmarked, newest first, with a link back into its chat.
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { Markdown } from '@/lib/markdown';
import { Logo, Splash } from '@/components/ui';

export default function SavedPage() {
  const { user } = useAuth();
  const router = useRouter();
  const [items, setItems] = useState(null);
  const [open, setOpen] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { if (user === null) router.replace('/login'); }, [user, router]);
  useEffect(() => {
    if (user) api('/api/bookmarks').then((r) => setItems(r.bookmarks)).catch((err) => setError(err.message));
  }, [user]);
  if (!user) return <Splash />;

  async function remove(b) {
    try {
      await api(`/api/bookmarks/${b.id}`, { method: 'DELETE' });
      setItems((list) => list.filter((x) => x.id !== b.id));
    } catch (err) { setError(err.message); }
  }

  return (
    <div className="mx-auto max-w-3xl px-4 py-6">
      <div className="mb-6 flex items-center gap-3">
        <Link href="/"><Logo /></Link>
        <span className="text-stone-400">/</span>
        <h1 className="text-lg font-semibold">🔖 Saved messages</h1>
        <Link href="/" className="ml-auto text-sm text-lumen-700 hover:underline dark:text-lumen-300">← Back to chats</Link>
      </div>
      {error && <p role="alert" className="mb-3 text-sm text-red-600">{error}</p>}
      {!items ? <p className="text-sm text-stone-500">Loading…</p> : items.length === 0 ? (
        <p className="rounded-xl border border-dashed border-stone-300 p-6 text-center text-sm text-stone-500 dark:border-stone-700">
          Nothing saved yet. Press 🔖 under any message to keep it here.
        </p>
      ) : (
        <ul className="space-y-3">
          {items.map((b) => (
            <li key={b.id} className="rounded-xl border border-line bg-surface-2 p-4">
              <div className="mb-1 flex flex-wrap items-center gap-2 text-xs text-stone-500">
                <span>{b.message.role === 'assistant' ? 'Reply' : 'Your message'} in</span>
                <Link href={`/?chat=${b.chat.id}#m-${b.message.id}`} className="font-medium text-lumen-700 hover:underline dark:text-lumen-300">{b.chat.title}</Link>
                <span>· {new Date(b.createdAt).toLocaleDateString(dateLocale())}</span>
                <button type="button" onClick={() => remove(b)} aria-label={`Remove from Saved: ${b.message.excerpt.slice(0, 40)}`} className="ml-auto rounded px-1.5 text-stone-400 hover:bg-stone-100 hover:text-red-600 dark:hover:bg-stone-800"><XClose aria-hidden className="h-4 w-4" /></button>
              </div>
              {b.note && <p className="mb-1 text-sm italic text-stone-600 dark:text-stone-400">{b.note}</p>}
              {open === b.id ? <Markdown text={b.message.content} /> : <p className="text-sm">{b.message.excerpt}</p>}
              {b.message.content.length > b.message.excerpt.length - 1 && (
                <button type="button" onClick={() => setOpen(open === b.id ? null : b.id)} className="mt-1 text-xs text-lumen-700 hover:underline dark:text-lumen-300">{open === b.id ? 'Show less' : 'Show all'}</button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
