'use client';
import { clockOpts, dateLocale } from '@/lib/format';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { api } from '@/lib/api';
import { ArrowLeft, FileCog, Gauge, Megaphone, ShieldAlert, SlidersHorizontal, Sparkles } from 'lucide-react';
import { Logo, cn } from './ui';
import { AdminFeedback, AdminUsers } from './AdminTables';
import AdminSite from './AdminSite';
import AdminRuntime from './AdminRuntime';
import { AdminReports } from './SecurityPanels';
import { DownvoteThemes, Experiments, LiveRooms, Playground, QuotaForecast, Retention } from './AdminInsights';
import { AbuseAlerts, Announcements, ErrorLog, Journeys } from './AdminSafety';

// Phase O: the admin page in tabs. /admin#<tab> opens one (notifications link to #abuse).
const TABS = [['overview', 'Overview'], ['config', 'Settings & content'], ['quality', 'Quality & tests'], ['safety', 'Safety & journeys'], ['people', 'People & announcements'], ['site', 'Site switches']];
const TAB_OF_HASH = { abuse: 'safety' };
const TAB_ICON = { config: FileCog, overview: Gauge, quality: Sparkles, safety: ShieldAlert, people: Megaphone, site: SlidersHorizontal };

const Card = ({ label, value, hint }) => (
  <div className="rounded-xl border border-line bg-surface-2 p-4 shadow-xs">
    <div className="text-xs font-medium text-ink-3">{label}</div>
    <div className="mt-2 text-[1.75rem] font-semibold leading-none tracking-tight tabular-nums text-ink">{value}</div>
    {hint && <div className="mt-2 text-xs text-ink-3">{hint}</div>}
  </div>
);
const secs = (ms) => (ms == null ? '–' : `${(ms / 1000).toFixed(1)} s`);

// Messages per day as bars (failures in red on top), labelled for screen readers too.
function DayChart({ days }) {
  const max = Math.max(1, ...days.map((d) => d.messages + d.failures));
  return (
    <figure className="rounded-xl border border-line bg-surface-2 p-4">
      <figcaption className="mb-3 text-sm font-medium">Messages per day <span className="text-xs font-normal text-stone-500">(red: failed replies)</span></figcaption>
      <div className="flex h-40 items-end gap-1" role="list">
        {days.map((d) => (
          <div key={d.day} role="listitem" aria-label={`${d.day}: ${d.messages} messages, ${d.failures} failed, ${d.activeUsers} people`} title={`${d.day}: ${d.messages} messages, ${d.failures} failed, ${d.activeUsers} people`} className="flex h-full flex-1 flex-col justify-end">
            <div className="rounded-t-sm bg-danger/70" style={{ height: `${(d.failures / max) * 100}%` }} />
            <div className="rounded-t-sm bg-lumen-500" style={{ height: `${(d.messages / max) * 100}%`, minHeight: d.messages ? 2 : 0 }} />
          </div>
        ))}
      </div>
      <div className="mt-1 flex justify-between text-[10px] text-stone-500"><span>{days[0]?.day.slice(5)}</span><span>{days.at(-1)?.day.slice(5)}</span></div>
    </figure>
  );
}

export default function AdminDashboard() {
  const [days, setDays] = useState(14);
  const [o, setO] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { api(`/api/admin/overview?days=${days}`).then(setO).catch((err) => setError(err.message)); }, [days]);
  const [tab, setTab] = useState('overview');
  useEffect(() => {
    const fromHash = () => { const h = window.location.hash.slice(1); setTab(TAB_OF_HASH[h] ?? (TABS.some(([t]) => t === h) ? h : 'overview')); };
    fromHash();
    window.addEventListener('hashchange', fromHash);
    return () => window.removeEventListener('hashchange', fromHash);
  }, []);
  const pick = (t) => { setTab(t); window.history.replaceState(null, '', `#${t}`); };

  return (
    <div className="admin-body min-h-screen bg-bg">
      <header className="sticky top-0 z-30 border-b border-line bg-bg/85 backdrop-blur-glass">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 pt-3 sm:px-6">
          <div className="flex items-center gap-2.5"><Link href="/" aria-label="Lumen home"><Logo /></Link><span className="text-ink-3">/</span><h1 className="font-semibold">Admin</h1></div>
          <div className="flex items-center gap-2 text-sm">
            <select aria-label="Period" value={days} onChange={(e) => setDays(Number(e.target.value))} className="!min-h-9 !py-1.5">
              {[7, 14, 30, 90].map((n) => <option key={n} value={n}>Last {n} days</option>)}
            </select>
            <Link href="/" className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line px-3 text-ink-2 transition hover:border-line-strong hover:text-ink"><ArrowLeft aria-hidden className="h-4 w-4" />Back to chats</Link>
          </div>
        </div>
        <div role="tablist" aria-label="Admin sections" className="scrollbar-none mx-auto mt-2 flex max-w-6xl gap-1 overflow-x-auto px-2 sm:px-4">
          {TABS.map(([t, label]) => {
            const I = TAB_ICON[t];
            return (
              <button key={t} role="tab" type="button" aria-selected={tab === t} onClick={() => pick(t)}
                className={cn('flex h-10 shrink-0 items-center gap-2 border-b-2 px-3 text-sm transition duration-fast', tab === t ? 'border-lumen-500 font-medium text-ink' : 'border-transparent text-ink-3 hover:text-ink')}>
                <I aria-hidden className={cn('h-4 w-4', tab === t && 'text-lumen-600 dark:text-lumen-400')} />{label}
              </button>
            );
          })}
        </div>
      </header>
      <main key={tab} className="mx-auto max-w-6xl animate-fade-in space-y-6 px-4 py-6 sm:px-6">
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      {tab === 'overview' && (!o ? (
        <div aria-label="Loading" className="grid grid-cols-2 gap-3 md:grid-cols-5">{Array.from({ length: 5 }, (_, i) => <div key={i} className="skeleton h-[6.5rem] rounded-xl" />)}</div>
      ) : (
        <>
          <section className="grid grid-cols-2 gap-3 md:grid-cols-5">
            <Card label="People" value={o.totals.users} hint={`${o.totals.activeToday} active today`} />
            <Card label="Chats" value={o.totals.chats} hint={`${o.totals.rooms} group rooms`} />
            <Card label="Replies" value={o.replies.count} hint={`last ${o.range.days} days`} />
            <Card label="Typical reply time" value={secs(o.replies.latencyMs.median)} hint={`slowest 10%: ${secs(o.replies.latencyMs.p90)}`} />
            <div className="col-span-2 md:col-span-1 [&>div]:h-full"><Card label="Ratings" value={o.ratings.positiveShare == null ? '–' : `${Math.round(o.ratings.positiveShare * 100)}% liked`} hint={`${o.ratings.up} up · ${o.ratings.down} down`} /></div>
          </section>
          <section className="grid gap-3 md:grid-cols-3">
            <div className="md:col-span-2"><DayChart days={o.perDay} /></div>
            <div className="space-y-3">
              <div className="rounded-xl border border-line bg-surface-2 p-4 text-sm">
                <h2 className="mb-2 font-medium">Free AI quota today</h2>
                {o.quota.models.length === 0 && <p className="text-stone-500">No requests yet.</p>}
                <ul className="space-y-1">{o.quota.models.map((m) => <li key={m.model} className="flex justify-between gap-2"><span className="truncate">{m.model}</span><span className={m.exhausted ? 'text-red-600' : ''}>{m.requests}{m.exhausted ? ' · used up' : ''}</span></li>)}</ul>
                <p className="mt-2 text-xs text-stone-500">Resets {new Date(o.quota.resetsAt).toLocaleString(dateLocale(), clockOpts({ hour: 'numeric', minute: '2-digit', weekday: 'short' }))}</p>
              </div>
              <div className="rounded-xl border border-line bg-surface-2 p-4 text-sm">
                <h2 className="mb-2 font-medium">AI errors</h2>
                {o.errors.length === 0 ? <p className="text-stone-500">None.</p> : <ul className="space-y-1">{o.errors.map((e) => <li key={e.code} className="flex justify-between"><span>{e.code.replace(/_/g, ' ')}</span><span>{e.count}</span></li>)}</ul>}
              </div>
            </div>
          </section>
          <QuotaForecast />
          <Retention />
        </>
      ))}
      {tab === 'quality' && <><DownvoteThemes /><Experiments /><Playground /><AdminFeedback /></>}
      {tab === 'safety' && <><AbuseAlerts /><ErrorLog /><AdminReports /><LiveRooms /><Journeys /></>}
      {tab === 'people' && <><AdminUsers /><Announcements /></>}
      {tab === 'site' && <AdminSite />}
      {tab === 'config' && <AdminRuntime />}
      </main>
    </div>
  );
}
