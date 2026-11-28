'use client';
import { clockOpts, dateLocale } from '@/lib/format';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { Button } from './ui';

const box = 'rounded-xl border border-line bg-surface-2 p-4';

// People: search, today's use, daily limit, disable / enable.
export function AdminUsers() {
  const { user: me } = useAuth();
  const [q, setQ] = useState('');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const load = (query = q) => api(`/api/admin/users?limit=50${query ? `&q=${encodeURIComponent(query)}` : ''}`).then(setData).catch((err) => setError(err.message));
  useEffect(() => { const t = setTimeout(() => load(q), 250); return () => clearTimeout(t); }, [q]); // eslint-disable-line react-hooks/exhaustive-deps

  async function update(u, body) {
    setError('');
    try {
      const r = await api(`/api/admin/users/${u.id}`, { method: 'PATCH', body });
      setData((d) => ({ ...d, users: d.users.map((x) => (x.id === u.id ? r.user : x)) }));
    } catch (err) {
      setError(err.message);
    }
  }
  const setLimit = (u) => {
    const value = window.prompt(`Daily message limit for ${u.name} (empty = the default)`, u.dailyMessageLimit ?? '');
    if (value === null) return;
    update(u, { dailyMessageLimit: value.trim() === '' ? null : Number(value) });
  };

  return (
    <section className={box}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-medium">People {data && <span className="text-sm font-normal text-stone-500">({data.total})</span>}</h2>
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name or email" aria-label="Search people"
          className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-sm dark:border-stone-700 dark:bg-stone-950" />
      </div>
      {error && <p role="alert" className="mb-2 text-sm text-red-600">{error}</p>}
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="text-xs text-stone-500"><tr><th className="py-1.5 pr-3">Name</th><th className="pr-3">Email</th><th className="pr-3">Today</th><th className="pr-3">Limit</th><th className="pr-3">Last active</th><th /></tr></thead>
          <tbody>
            {data?.users.map((u) => (
              <tr key={u.id} className="border-t border-stone-100 dark:border-stone-800">
                <td className="py-2 pr-3">{u.name}{u.role === 'admin' && <span className="ml-1 text-[10px] uppercase text-lumen-700 dark:text-lumen-300">admin</span>}{u.disabled && <span className="ml-1 text-[10px] uppercase text-red-600">disabled</span>}</td>
                <td className="pr-3 text-stone-500">{u.email}</td>
                <td className="pr-3 tabular-nums">{u.messagesToday}</td>
                <td className="pr-3"><button type="button" className="underline decoration-dotted" onClick={() => setLimit(u)}>{u.dailyMessageLimit ?? 'default'}</button></td>
                <td className="pr-3 text-stone-500">{u.lastActiveAt ? new Date(u.lastActiveAt).toLocaleString(dateLocale(), clockOpts({ day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })) : '–'}</td>
                <td className="text-right">
                  {u.id !== me.id && (
                    <Button variant="ghost" className={`px-2 py-1 text-xs ${u.disabled ? '' : 'text-red-600'}`} onClick={() => update(u, { disabled: !u.disabled })}>{u.disabled ? 'Enable' : 'Disable'}</Button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

// Ratings, newest first: what people liked and, more useful, what they did not.
export function AdminFeedback() {
  const [rating, setRating] = useState('down');
  const [data, setData] = useState(null);
  useEffect(() => { api(`/api/admin/feedback?limit=20${rating ? `&rating=${rating}` : ''}`).then(setData).catch(() => setData({ feedback: [], total: 0 })); }, [rating]);
  return (
    <section className={box}>
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="font-medium">Feedback {data && <span className="text-sm font-normal text-stone-500">({data.total})</span>}</h2>
        <select aria-label="Which ratings" value={rating} onChange={(e) => setRating(e.target.value)} className="rounded-lg border border-stone-300 bg-white px-2 py-1.5 text-sm dark:border-stone-700 dark:bg-stone-900">
          <option value="down">Disliked only</option><option value="up">Liked only</option><option value="">All</option>
        </select>
      </div>
      {data?.feedback.length === 0 && <p className="text-sm text-stone-500">No ratings yet.</p>}
      <ul className="space-y-3">
        {data?.feedback.map((f) => (
          <li key={f.id} className="rounded-lg border border-stone-100 p-3 text-sm dark:border-stone-800">
            <div className="mb-1 flex justify-between text-xs text-stone-500"><span><span className={f.rating === 'up' ? 'font-medium text-success' : 'font-medium text-danger'}>{f.rating === 'up' ? 'Liked' : 'Disliked'}</span> · {f.by?.name ?? 'Deleted account'} · {f.model ?? 'unknown model'}</span><span>{new Date(f.createdAt).toLocaleDateString(dateLocale())}</span></div>
            {f.comment && <p className="mb-1 font-medium">“{f.comment}”</p>}
            {f.question && <p className="text-stone-500">Q: {f.question}</p>}
            {f.reply && <p className="text-stone-600 dark:text-stone-400">A: {f.reply}</p>}
          </li>
        ))}
      </ul>
    </section>
  );
}
