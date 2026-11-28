'use client';
import { clockOpts, dateLocale } from '@/lib/format';
// 🟢 The public status page: is Lumen up, can the AI answer right now (the free daily quota),
// how fast replies are, and the last 7 days. Open to everyone, signed in or not; no user data.
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { API_URL } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { t as tr } from '@/lib/i18n';
import { Logo } from '@/components/ui';

export default function StatusPage() {
  const { user } = useAuth();
  const lang = user?.settings?.uiLanguage ?? 'en';
  const t = (k) => tr(lang, k);
  const [s, setS] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    const load = () => fetch(`${API_URL}/api/status`).then((r) => r.json()).then((d) => { setS(d); setError(''); }).catch(() => setError('The Lumen server is not answering right now.'));
    load();
    const id = setInterval(load, 60_000);
    return () => clearInterval(id);
  }, []);
  const overall = error ? 'down' : s?.overall;
  const color = overall === 'ok' ? 'bg-emerald-600' : overall === 'degraded' ? 'bg-amber-600' : 'bg-red-600';
  return (
    <div className="mx-auto max-w-2xl px-4 py-8">
      <div className="mb-6 flex items-center gap-3">
        <Link href="/"><Logo /></Link>
        <span className="text-stone-400">/</span>
        <h1 className="text-lg font-semibold">{t('status.title')}</h1>
      </div>
      {!s && !error ? <p className="text-sm text-stone-500">…</p> : (
        <>
          <div className={`mb-6 flex items-center gap-3 rounded-2xl p-4 text-white ${color}`} role="status" aria-label="Overall status">
            <span className="text-2xl" aria-hidden>{overall === 'ok' ? '✓' : overall === 'degraded' ? '!' : '✕'}</span>
            <span className="text-lg font-semibold">{error || t(`status.${overall}`)}</span>
          </div>
          {s && (
            <>
              <ul className="mb-6 divide-y divide-stone-200 rounded-xl border border-line bg-surface-2 divide-line" aria-label="Components">
                {s.components.map((c) => (
                  <li key={c.id} className="p-3 text-sm">
                    <div className="flex items-center gap-2"><span className={`h-2.5 w-2.5 rounded-full ${c.ok ? 'bg-emerald-500' : 'bg-red-500'}`} aria-hidden /><span className="font-medium">{c.name}</span><span className="ml-auto text-xs text-stone-500">{c.ok ? 'Operational' : 'Not available'}</span></div>
                    {c.note && <p className="mt-1 text-xs text-stone-500">{c.note}</p>}
                  </li>
                ))}
              </ul>
              <div className="mb-6 grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
                <div className="rounded-xl bg-stone-100 p-3 dark:bg-stone-900"><div className="text-xs text-stone-500">{t('status.uptime')} · database</div><div className="text-xl font-semibold">{s.uptime24h.database ?? '–'}%</div></div>
                <div className="rounded-xl bg-stone-100 p-3 dark:bg-stone-900"><div className="text-xs text-stone-500">{t('status.uptime')} · AI</div><div className="text-xl font-semibold">{s.uptime24h.ai ?? '–'}%</div></div>
                <div className="rounded-xl bg-stone-100 p-3 dark:bg-stone-900"><div className="text-xs text-stone-500">{t('status.reply')}</div><div className="text-xl font-semibold">{s.replyMs ? `${(s.replyMs / 1000).toFixed(1)} s` : '–'}</div></div>
              </div>
              {s.days.length > 0 && (
                <section aria-label={t('status.days')}>
                  <h2 className="mb-2 text-sm font-semibold">{t('status.days')}</h2>
                  <ol className="flex gap-1">
                    {s.days.map((d) => (
                      <li key={d.day} title={`${d.day}: database ${d.database}%, AI ${d.ai}%`} aria-label={`${d.day}: database ${d.database}%, AI ${d.ai}%`}
                        className={`h-10 flex-1 rounded ${d.database < 99 ? 'bg-red-400' : d.ai < 90 ? 'bg-amber-400' : 'bg-emerald-400'}`} />
                    ))}
                  </ol>
                  <p className="mt-1 text-xs text-stone-500">Amber: the free AI quota ran out for part of the day (it resets at 1:30 pm IST).</p>
                </section>
              )}
              <p className="mt-6 text-xs text-stone-500">{t('status.since')} {new Date(s.startedAt).toLocaleString(dateLocale(), clockOpts())} · updated {new Date(s.now).toLocaleTimeString(dateLocale(), clockOpts())}</p>
            </>
          )}
        </>
      )}
    </div>
  );
}
