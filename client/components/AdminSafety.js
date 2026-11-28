'use client';
import { clockOpts, dateLocale } from '@/lib/format';
import { AlertTriangle, FileText, MousePointerClick, Pause, Play } from 'lucide-react';
import { X as XClose } from 'lucide-react';
// Phase O admin: abuse alerts, user journey replay (pages and button labels only), bulk announcements.
import { useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { Button } from './ui';
import { box, field, useData } from './AdminInsights';

const when = (d) => (d ? new Date(d).toLocaleString(dateLocale(), clockOpts({ day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })) : '–');
const KIND = { message_burst: 'Message burst', api_burst: 'API burst', login_failures: 'Wrong passwords', signup_spike: 'Sign-up spike', reported_chat: 'Reported chat' };

export function AbuseAlerts() {
  const [status, setStatus] = useState('open');
  const { data, error, load } = useData(`/api/admin/abuse?status=${status}`);
  const [msg, setMsg] = useState('');
  async function scan() {
    setMsg('Scanning…');
    try { const r = await api('/api/admin/abuse/scan', { method: 'POST' }); setMsg(r.created ? `${r.created} new alert(s).` : 'Nothing new.'); load(); } catch (err) { setMsg(err.message); }
  }
  async function set(a, s) {
    try { await api(`/api/admin/abuse/${a.id}`, { method: 'PATCH', body: { status: s } }); load(); } catch (err) { setMsg(err.message); }
  }
  async function disable(a) {
    if (!window.confirm(`Disable ${a.user.email}? They are signed out at once.`)) return;
    try { await api(`/api/admin/users/${a.user.id}`, { method: 'PATCH', body: { disabled: true } }); await set(a, 'resolved'); } catch (err) { setMsg(err.message); }
  }
  return (
    <section id="abuse" className={box} aria-label="Abuse alerts">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h2 className="font-semibold">Abuse alerts</h2>
        <select aria-label="Alert status" value={status} onChange={(e) => setStatus(e.target.value)} className={`${field} ml-auto py-1`}>
          {['open', 'resolved', 'dismissed', 'all'].map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
        <Button onClick={scan}>Scan now</Button>
      </div>
      <p className="text-xs text-stone-500">Checked every 15 minutes: message bursts, API-key bursts, repeated wrong passwords, sign-up spikes, chats with several reports. Admins get a notification for new ones.</p>
      {msg && <p role="status" className="mt-2">{msg}</p>}
      {error && <p role="alert" className="mt-2 text-red-600">{error}</p>}
      {data && (!data.alerts.length ? <p className="mt-2 text-stone-500">No {status === 'all' ? '' : status} alerts.</p> : (
        <ul className="mt-2 space-y-2">
          {data.alerts.map((a) => (
            <li key={a.id} className="rounded-lg border border-stone-200 p-2 dark:border-stone-700">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{KIND[a.kind]}</span>
                <span className="text-xs text-stone-500">{when(a.createdAt)}</span>
                {a.status !== 'open' && <span className="rounded-full bg-stone-100 px-2 text-xs dark:bg-stone-800">{a.status}</span>}
              </div>
              <p>{a.detail}{a.user && <> · <span className="text-stone-600 dark:text-stone-400">{a.user.name} ({a.user.email}){a.user.disabled && ' · disabled'}</span></>}</p>
              {a.status === 'open' && (
                <div className="mt-1 flex gap-2 text-xs">
                  <Button variant="ghost" className="px-2 py-1" onClick={() => set(a, 'resolved')}>Resolved</Button>
                  <Button variant="ghost" className="px-2 py-1" onClick={() => set(a, 'dismissed')}>Not a problem</Button>
                  {a.user && !a.user.disabled && <Button variant="ghost" className="px-2 py-1 text-red-600" onClick={() => disable(a)}>Disable account</Button>}
                </div>
              )}
            </li>
          ))}
        </ul>
      ))}
    </section>
  );
}

function Replay({ session, onClose }) {
  const { data, error } = useData(`/api/admin/journeys/${session}`);
  const [at, setAt] = useState(-1);
  const [playing, setPlaying] = useState(false);
  const timer = useRef(null);
  const steps = data?.steps ?? [];
  useEffect(() => {
    if (!playing) return undefined;
    if (at >= steps.length - 1) { setPlaying(false); return undefined; }
    // Real gaps between steps, sped up (at most 1.5 s on screen).
    const gap = at < 0 ? 300 : Math.min(1500, Math.max(250, (new Date(steps[at + 1].t) - new Date(steps[at].t)) / 4));
    timer.current = setTimeout(() => setAt((i) => i + 1), gap);
    return () => clearTimeout(timer.current);
  }, [playing, at, steps]);
  const start = steps.length ? new Date(steps[0].t) : null;
  return (
    <div className="mt-2 rounded-lg border border-lumen-300 p-2 dark:border-lumen-700" aria-label="Journey replay">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <span className="font-medium">{data?.user.name}</span><span className="text-xs text-stone-500">{steps.length} steps</span>
        <Button className="ml-auto px-2 py-1 text-xs" onClick={() => { if (at >= steps.length - 1) setAt(-1); setPlaying((p) => !p); }}>{playing ? <><Pause aria-hidden className="mr-1 h-3.5 w-3.5" />Pause</> : <><Play aria-hidden className="mr-1 h-3.5 w-3.5" />Replay</>}</Button>
        <Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => { setPlaying(false); setAt((i) => Math.min(steps.length - 1, i + 1)); }}>Step ›</Button>
        <Button variant="ghost" className="px-2 py-1 text-xs" onClick={onClose} aria-label="Close replay"><XClose aria-hidden className="h-4 w-4" /></Button>
      </div>
      {error && <p role="alert" className="text-red-600">{error}</p>}
      <ol className="max-h-72 space-y-0.5 overflow-y-auto text-xs">
        {steps.map((s, i) => (
          <li key={i} aria-current={i === at ? 'step' : undefined} className={`flex gap-2 rounded px-1 ${i === at ? 'bg-lumen-100 font-semibold dark:bg-lumen-700/30' : i < at ? 'text-stone-400' : ''}`}>
            <span className="w-12 shrink-0 tabular-nums text-stone-500">+{Math.round((new Date(s.t) - start) / 1000)} s</span>
            <span className="w-4 shrink-0 pt-0.5 text-ink-3">{s.type === 'page' ? <FileText aria-hidden className="h-3 w-3" /> : s.type === 'error' ? <AlertTriangle aria-hidden className="h-3 w-3 text-danger" /> : <MousePointerClick aria-hidden className="h-3 w-3" />}</span>
            <span className="min-w-0 flex-1 truncate">{s.type === 'page' ? `opened ${s.path}` : s.type === 'error' ? s.name : `pressed “${s.name || '(no label)'}”`}</span>
            {s.type !== 'page' && <span className="shrink-0 text-stone-400">{s.path}</span>}
          </li>
        ))}
      </ol>
    </div>
  );
}

export function Journeys() {
  const [email, setEmail] = useState('');
  const [query, setQuery] = useState('');
  const { data, error } = useData(`/api/admin/journeys${query ? `?email=${encodeURIComponent(query)}` : ''}`);
  const [open, setOpen] = useState(null);
  return (
    <section className={box} aria-label="User journeys">
      <h2 className="mb-1 font-semibold">User journeys</h2>
      <p className="mb-2 text-xs text-stone-500">Pages opened and buttons pressed, by their label — never message text, chat titles or anything typed. People can switch this off; kept 30 days.</p>
      <form onSubmit={(e) => { e.preventDefault(); setQuery(email.trim()); }} className="mb-2 flex gap-2">
        <input type="search" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Filter by email" aria-label="Journey email" className={`${field} min-w-0 flex-1`} />
        <Button type="submit">Show</Button>
      </form>
      {error && <p role="alert" className="text-red-600">{error}</p>}
      {data && (!data.journeys.length ? <p className="text-stone-500">No journeys{query ? ' for that email' : ''} yet.</p> : (
        <ul className="space-y-1">
          {data.journeys.map((j) => (
            <li key={j.session}>
              <button type="button" onClick={() => setOpen(open === j.session ? null : j.session)} className="flex w-full items-center gap-2 rounded px-1 py-1 text-left hover:bg-stone-100 dark:hover:bg-stone-800">
                <span className="font-medium">{j.user.name}</span><span className="text-xs text-stone-500">{j.user.email}</span>
                <span className="ml-auto text-xs text-stone-500">{when(j.first)} · {j.steps} steps</span>
              </button>
              {open === j.session && <Replay session={j.session} onClose={() => setOpen(null)} />}
            </li>
          ))}
        </ul>
      ))}
    </section>
  );
}

const SEGMENTS = [['all', 'Everyone'], ['active7', 'Active in the last 7 days'], ['inactive14', 'Not seen for 14+ days'], ['new7', 'Joined in the last 7 days'], ['admins', 'Admins only'], ['emails', 'These emails…']];

export function Announcements() {
  const { data, error, load } = useData('/api/admin/announcements');
  const [form, setForm] = useState({ title: '', body: '', url: '/', segment: 'all', emails: '', sendAt: '' });
  const [people, setPeople] = useState(null);
  const [msg, setMsg] = useState('');
  const emails = form.emails.split(/[\s,]+/).map((e) => e.trim()).filter(Boolean);
  const emailKey = emails.join(',');
  useEffect(() => {
    const qs = new URLSearchParams({ segment: form.segment, ...(form.segment === 'emails' && { emails: emailKey }) });
    const id = setTimeout(() => api(`/api/admin/announcements/audience?${qs}`).then((r) => setPeople(r.people)).catch(() => setPeople(null)), 300);
    return () => clearTimeout(id);
  }, [form.segment, emailKey]);
  async function send(e) {
    e.preventDefault();
    const later = form.sendAt ? new Date(form.sendAt) : null;
    if (!window.confirm(`${later ? `Schedule for ${when(later)}` : 'Send now'} to ${people ?? '?'} people?`)) return;
    try {
      const body = { title: form.title, body: form.body, url: form.url || '/', segment: form.segment, ...(form.segment === 'emails' && { emails }), ...(later && { sendAt: later.toISOString() }) };
      const r = (await api('/api/admin/announcements', { method: 'POST', body })).announcement;
      setMsg(r.status === 'sent' ? `Sent to ${r.sentCount} ${r.sentCount === 1 ? 'person' : 'people'}.` : `Scheduled for ${when(r.sendAt)}.`);
      setForm({ ...form, title: '', body: '', sendAt: '' });
      load();
    } catch (err) { setMsg(err.message); }
  }
  async function cancel(a) {
    try { await api(`/api/admin/announcements/${a.id}`, { method: 'DELETE' }); load(); } catch (err) { setMsg(err.message); }
  }
  return (
    <section className={box} aria-label="Announcements">
      <h2 className="mb-1 font-semibold">Bulk announcements</h2>
      <p className="mb-2 text-xs text-stone-500">An in-app notification (and a push notification where people allowed it). For a banner on every page, use Site switches.</p>
      <form onSubmit={send} className="space-y-2" aria-label="New announcement">
        <input required minLength={3} maxLength={120} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Title" aria-label="Announcement title" className={`${field} w-full`} />
        <textarea maxLength={500} rows={2} value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} placeholder="Message (optional)" aria-label="Announcement message" className={`${field} w-full`} />
        <div className="flex flex-wrap gap-2">
          <input maxLength={300} value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} placeholder="/community" aria-label="Opens page" className={`${field} w-40`} />
          <select value={form.segment} onChange={(e) => setForm({ ...form, segment: e.target.value })} aria-label="Send to" className={field}>
            {SEGMENTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
          <input type="datetime-local" value={form.sendAt} onChange={(e) => setForm({ ...form, sendAt: e.target.value })} aria-label="Send at (empty = now)" className={field} />
        </div>
        {form.segment === 'emails' && <textarea rows={2} value={form.emails} onChange={(e) => setForm({ ...form, emails: e.target.value })} placeholder="Emails, separated by commas or new lines" aria-label="Emails" className={`${field} w-full`} />}
        <div className="flex items-center gap-2">
          <span aria-label="Audience" className="text-xs text-stone-500">{people == null ? '…' : `${people} ${people === 1 ? 'person' : 'people'}`}</span>
          <Button type="submit" className="ml-auto" disabled={!people}>{form.sendAt ? 'Schedule' : 'Send now'}</Button>
        </div>
      </form>
      {msg && <p role="status" className="mt-2">{msg}</p>}
      {error && <p role="alert" className="mt-2 text-red-600">{error}</p>}
      {data?.announcements.length > 0 && (
        <ul className="mt-3 space-y-1 text-xs" aria-label="Sent and scheduled">
          {data.announcements.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center gap-2 border-t border-stone-100 pt-1 dark:border-stone-800">
              <span className="font-medium">{a.title}</span>
              <span className="text-stone-500">{SEGMENTS.find(([v]) => v === a.segment)?.[1]}</span>
              <span className="ml-auto">{a.status === 'sent' ? `sent to ${a.sentCount}, ${when(a.sentAt)}` : a.status === 'scheduled' ? `scheduled ${when(a.sendAt)}` : a.status}</span>
              {a.status === 'scheduled' && <Button variant="ghost" className="px-2 py-0.5 text-red-600" onClick={() => cancel(a)}>Cancel</Button>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// Phase P: the error log — server 500s and errors the app reported from browsers, grouped per kind
// per day (also sent to Sentry when SENTRY_DSN is set on the server).
export function ErrorLog() {
  const [source, setSource] = useState('');
  const { data, error, load } = useData(`/api/admin/errors${source ? `?source=${source}` : ''}`);
  const [open, setOpen] = useState(null);
  return (
    <section className={box} aria-label="Error log">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h2 className="font-semibold">Errors</h2>
        <span className="text-xs text-stone-500">{data ? (data.sentry ? 'Also sent to Sentry' : 'Sentry not set up (SENTRY_DSN): kept here only') : ''}</span>
        <select aria-label="Error source" value={source} onChange={(e) => setSource(e.target.value)} className={`${field} ml-auto py-1`}>
          <option value="">Server and app</option><option value="server">Server</option><option value="client">App (browsers)</option>
        </select>
        <Button variant="ghost" className="px-2 py-1" onClick={load}>Refresh</Button>
      </div>
      {error && <p role="alert" className="text-red-600">{error}</p>}
      {data && (!data.errors.length ? <p className="text-stone-500">No errors in the last 30 days.</p> : (
        <ul className="space-y-1">
          {data.errors.map((e) => (
            <li key={e.id} className="rounded-lg border border-stone-200 p-2 dark:border-stone-700">
              <button type="button" onClick={() => setOpen(open === e.id ? null : e.id)} className="flex w-full flex-wrap items-center gap-2 text-left">
                <span className={`rounded px-1.5 text-xs ${e.source === 'server' ? 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-200' : 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200'}`}>{e.source}</span>
                <span className="min-w-0 flex-1 truncate font-mono text-xs">{e.message}</span>
                <span className="text-xs text-stone-500">×{e.count} · {when(e.lastAt)}{e.sentToSentry ? ' · Sentry' : ''}</span>
              </button>
              {open === e.id && <pre className="mt-2 max-h-60 overflow-auto whitespace-pre-wrap rounded bg-stone-100 p-2 text-[11px] dark:bg-stone-800">{e.path}{'\n'}{e.stack || '(no stack)'}</pre>}
            </li>
          ))}
        </ul>
      ))}
    </section>
  );
}
