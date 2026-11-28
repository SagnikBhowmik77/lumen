'use client';
import { dateLocale } from '@/lib/format';
// 🔔 The notification inbox: unread count, live updates, mark as read, open what it points to.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import { getSocket } from '@/lib/socket';
import { Bell, BellOff, X } from 'lucide-react';

const ago = (d) => {
  const s = Math.max(0, (Date.now() - new Date(d)) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(d).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short' });
};

export default function NotificationBell() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [data, setData] = useState({ notifications: [], unread: 0 });
  const box = useRef(null);
  const load = useCallback(() => api('/api/notifications?limit=30').then(setData).catch(() => {}), []);

  useEffect(() => {
    load();
    const socket = getSocket();
    const onNew = ({ notification }) => setData((d) => ({
      notifications: [notification, ...d.notifications.filter((n) => n.id !== notification.id)].slice(0, 30),
      unread: d.unread + 1,
    }));
    socket.on('notification:new', onNew);
    socket.on('connect', load);
    return () => { socket.off('notification:new', onNew); socket.off('connect', load); };
  }, [load]);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (box.current && !box.current.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);

  async function markAll() {
    const r = await api('/api/notifications/read', { method: 'POST', body: { all: true } }).catch(() => null);
    if (r) setData((d) => ({ notifications: d.notifications.map((n) => ({ ...n, read: true })), unread: r.unread }));
  }
  function openItem(n) {
    if (!n.read) {
      setData((d) => ({ notifications: d.notifications.map((x) => (x.id === n.id ? { ...x, read: true } : x)), unread: Math.max(0, d.unread - 1) }));
      api('/api/notifications/read', { method: 'POST', body: { ids: [n.id] } }).catch(() => {});
    }
    setOpen(false);
    if (n.url && n.url !== '/') router.push(n.url);
  }
  async function remove(n) {
    await api(`/api/notifications/${n.id}`, { method: 'DELETE' }).catch(() => {});
    setData((d) => ({ notifications: d.notifications.filter((x) => x.id !== n.id), unread: Math.max(0, d.unread - (n.read ? 0 : 1)) }));
  }

  return (
    <div ref={box} className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-label={data.unread ? `Notifications, ${data.unread} unread` : 'Notifications'} aria-expanded={open}
        className="relative grid h-9 w-9 place-items-center rounded-lg text-ink-2 transition hover:bg-ink/[0.06] hover:text-ink active:scale-[0.97]">
        <Bell aria-hidden className="h-[18px] w-[18px]" />
        {data.unread > 0 && <span className="tabular absolute right-0.5 top-0.5 min-w-4 rounded-full bg-lumen-500 px-1 text-[10px] font-semibold leading-4 text-stone-950 ring-2 ring-surface-1">{data.unread > 9 ? '9+' : data.unread}</span>}
      </button>
      {open && (
        <div role="dialog" aria-label="Notifications" className="absolute bottom-full left-0 z-50 mb-2 w-80 max-w-[85vw] animate-fade-up overflow-hidden rounded-xl border border-line bg-surface-3 shadow-lg">
          <div className="flex items-center justify-between border-b border-line px-3.5 py-2.5">
            <span className="text-sm font-semibold text-ink">Notifications</span>
            {data.unread > 0 && <button type="button" onClick={markAll} className="text-xs font-medium text-lumen-700 hover:underline dark:text-lumen-300">Mark all read</button>}
          </div>
          <ul className="max-h-80 overflow-y-auto">
            {data.notifications.length === 0 && <li className="px-3 py-8 text-center text-sm text-ink-3"><BellOff aria-hidden className="mx-auto mb-2 h-5 w-5" />You are all caught up.</li>}
            {data.notifications.map((n) => (
              <li key={n.id} className={`group flex gap-2 border-b border-line px-3.5 py-2.5 last:border-0 ${n.read ? '' : 'bg-lumen-500/[0.06]'}`}>
                <button type="button" onClick={() => openItem(n)} className="min-w-0 flex-1 text-left">
                  <span className="block text-sm font-medium text-ink">{!n.read && <span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-lumen-500" aria-label="Unread" />}{n.title}</span>
                  {n.body && <span className="line-clamp-2 block text-xs text-ink-2">{n.body}</span>}
                  <span className="text-2xs text-ink-3">{ago(n.createdAt)}</span>
                </button>
                <button type="button" onClick={() => remove(n)} aria-label={`Delete notification: ${n.title}`} className="grid h-6 w-6 shrink-0 place-items-center self-start rounded-md text-ink-3 opacity-60 hover:bg-ink/[0.07] hover:text-ink group-hover:opacity-100"><X aria-hidden className="h-3.5 w-3.5" /></button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
