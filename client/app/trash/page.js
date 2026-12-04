'use client';
import { dateLocale } from '@/lib/format';
// 🗑 Trash: chats deleted in the last 30 days. Restore them, or delete them for good.
import { useCallback, useEffect, useState } from 'react';
import FeatureShell from '@/components/FeatureShell';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useT } from '@/lib/i18n';
import { Button, Splash } from '@/components/ui';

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
    <FeatureShell area="trash" title={t('trash.title').replace(/^🗑\s*/u, '')} blurb={t('trash.intro')}
      stats={chats?.length ? [[chats.length, chats.length === 1 ? 'chat' : 'chats']] : null}>
      {msg && <p role="status" className="mb-2 text-sm">{msg}</p>}
      {!chats ? <p className="text-sm text-stone-500">…</p> : !chats.length ? (
        <p className="empty-state">{t('trash.empty')}</p>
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
    </FeatureShell>
  );
}
