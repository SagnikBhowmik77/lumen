'use client';
import { dateLocale } from '@/lib/format';
// 🗑 Trash: chats deleted in the last 30 days. Restore them, or delete them for good.
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useT } from '@/lib/i18n';
import { Button, Logo, Splash } from '@/components/ui';

export default function TrashPage() {
  const { user } = useAuth();
  const { t } = useT();
  const router = useRouter();
  const [chats, setChats] = useState(null);
  const [msg, setMsg] = useState('');
  const load = useCallback(() => api('/api/chats/trash').then((r) => setChats(r.chats)).catch((err) => setMsg(err.message)), []);
  useEffect(() => { if (user === null) router.replace('/login'); else if (user) load(); }, [user, router, load]);
  if (!user) return <Splash />;
  const date = (d) => new Date(d).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short', year: 'numeric' });
  async function restore(c) {
    try { await api('/api/chats/trash/restore', { method: 'POST', body: { ids: [c.id] } }); setChats((l) => l.filter((x) => x.id !== c.id)); setMsg(`“${c.title}” is back in your chats.`); } catch (err) { setMsg(err.message); }
  }
  async function forever(c) {
    if (!window.confirm(t('trash.confirmForever', { title: c.title }))) return;
    try { await api('/api/chats/bulk', { method: 'POST', body: { ids: [c.id], action: 'purge' } }); setChats((l) => l.filter((x) => x.id !== c.id)); } catch (err) { setMsg(err.message); }
  }
  async function emptyAll() {
    if (!window.confirm(t('trash.confirmEmpty', { n: chats.length }))) return;
    try { await api('/api/chats/trash', { method: 'DELETE' }); setChats([]); } catch (err) { setMsg(err.message); }
  }
  return (
    <div className="mx-auto max-w-2xl px-4 py-6">
      <div className="mb-4 flex items-center gap-3">
        <Link href="/"><Logo /></Link>
        <span className="text-stone-400">/</span>
        <h1 className="text-lg font-semibold">{t('trash.title')}</h1>
        <Link href="/" className="ml-auto text-sm text-lumen-700 hover:underline dark:text-lumen-300">{t('back')}</Link>
      </div>
      <p className="mb-3 text-sm text-stone-500">{t('trash.intro')}</p>
      {msg && <p role="status" className="mb-2 text-sm">{msg}</p>}
      {!chats ? <p className="text-sm text-stone-500">…</p> : !chats.length ? (
        <p className="rounded-xl border border-dashed border-stone-300 p-6 text-center text-sm text-stone-500 dark:border-stone-700">{t('trash.empty')}</p>
      ) : (
        <>
          <ul className="space-y-2" data-private>
            {chats.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-surface-2 p-3 text-sm">
                <span className="min-w-0 flex-1 truncate font-medium">{c.room ? '👥 ' : ''}{c.title}</span>
                <span className="text-xs text-stone-500">{c.messageCount} msgs · {t('trash.goneOn', { date: date(c.purgeAt) })}</span>
                <Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => restore(c)} aria-label={`Restore ${c.title}`}>{t('trash.restore')}</Button>
                <Button variant="ghost" className="px-2 py-1 text-xs text-red-600" onClick={() => forever(c)} aria-label={`Delete ${c.title} forever`}>{t('trash.forever')}</Button>
              </li>
            ))}
          </ul>
          <div className="mt-4 flex justify-end"><Button variant="outline" className="text-red-600" onClick={emptyAll}>{t('trash.emptyAll')}</Button></div>
        </>
      )}
    </div>
  );
}
