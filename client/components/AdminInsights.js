'use client';
import { clockOpts, dateLocale } from '@/lib/format';
// Phase O admin: quota forecast, retention, 👎 themes, live rooms, prompt playground, A/B tests.
import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { Button } from './ui';

export const box = 'rounded-xl border border-line bg-surface-2 p-4 text-sm';
export const field = 'rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm dark:border-stone-700 dark:bg-stone-950';
const pct = (x) => (x == null ? '–' : `${Math.round(x * 100)}%`);
const time = (d) => (d ? new Date(d).toLocaleTimeString(dateLocale(), clockOpts({ hour: 'numeric', minute: '2-digit' })) : '–');

export function useData(path) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => api(path).then((d) => { setData(d); setError(''); }).catch((err) => setError(err.message)), [path]);
  useEffect(() => { load(); }, [load]);
  return { data, error, load };
}

export function QuotaForecast() {
  const { data, error } = useData('/api/admin/insights/quota');
  return (
    <section className={box} aria-label="Quota forecast">
      <h2 className="mb-1 font-semibold">Free AI quota forecast</h2>
      {error && <p role="alert" className="text-red-600">{error}</p>}
      {data && (
        <>
          <p className="mb-2 text-xs text-stone-500">Resets in {data.hoursLeft} h (midnight US Pacific). Messages today: {data.messages.today} (yesterday {data.messages.yesterday}).</p>
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead className="text-xs text-stone-500"><tr><th className="py-1">Model</th><th>Today</th><th>By reset</th><th>Avg / day</th><th>Ran out at</th><th>Runs out</th></tr></thead>
              <tbody>{data.models.map((m) => (
                <tr key={m.model} className="border-t border-stone-100 dark:border-stone-800">
                  <td className="py-1"><span className="font-medium">{m.model}</span> <span className="text-xs text-stone-500">{m.role}</span></td>
                  <td>{m.usedToday}</td><td>{m.projectedToday}</td><td>{m.averagePerDay ?? '–'}</td><td>{m.knownLimit ?? 'not yet'}</td>
                  <td className={m.exhausted || m.runsOutAt ? 'text-red-600' : 'text-emerald-700 dark:text-emerald-400'}>{m.exhausted ? 'used up' : m.runsOutAt ? `~${time(m.runsOutAt)}` : 'ok'}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-stone-500">“Ran out at” is the request count on a recent day when Google said the model’s quota was used up.</p>
        </>
      )}
    </section>
  );
}

export function Retention() {
  const { data, error } = useData('/api/admin/insights/retention');
  const max = Math.max(1, ...(data?.dauPerDay ?? []).map((x) => x.active));
  return (
    <section className={box} aria-label="Retention">
      <h2 className="mb-2 font-semibold">Retention</h2>
      {error && <p role="alert" className="text-red-600">{error}</p>}
      {data && (
        <>
          <div className="grid grid-cols-3 gap-2 text-center sm:grid-cols-6">
            {[['DAU', data.dau], ['WAU', data.wau], ['MAU', data.mau], ['DAU/MAU', pct(data.stickiness)], ['Day-1 return', pct(data.day1.rate)], ['Day-7 return', pct(data.day7.rate)]].map(([l, v]) => (
              <div key={l} className="rounded-lg bg-stone-50 p-2 dark:bg-stone-800"><div className="text-xs text-stone-500">{l}</div><div className="text-lg font-semibold tabular-nums">{v}</div></div>
            ))}
          </div>
          <div className="mt-3 flex h-20 items-end gap-1" role="list" aria-label="Active people per day">
            {data.dauPerDay.map((d) => <div key={d.day} role="listitem" aria-label={`${d.day}: ${d.active}`} title={`${d.day}: ${d.active}`} className="flex-1 rounded-t bg-lumen-500" style={{ height: `${(d.active / max) * 100}%`, minHeight: d.active ? 2 : 0 }} />)}
          </div>
          <details className="mt-2"><summary className="cursor-pointer text-xs text-stone-500">By sign-up day</summary>
            <table className="mt-1 w-full text-left text-xs"><thead className="text-stone-500"><tr><th>Joined</th><th>People</th><th>Came back day 1</th><th>Day 7</th></tr></thead>
              <tbody>{data.cohorts.map((c) => <tr key={c.day}><td>{c.day}</td><td>{c.size}</td><td>{c.d1Ready ? c.d1 : '…'}</td><td>{c.d7Ready ? c.d7 : '…'}</td></tr>)}</tbody></table>
          </details>
        </>
      )}
    </section>
  );
}

export function DownvoteThemes() {
  const [days, setDays] = useState(30);
  const [state, setState] = useState({ busy: false, data: null, error: '' });
  async function run() {
    setState({ busy: true, data: null, error: '' });
    try { setState({ busy: false, data: await api('/api/admin/insights/downvotes', { method: 'POST', body: { days } }), error: '' }); } catch (err) { setState({ busy: false, data: null, error: err.message }); }
  }
  return (
    <section className={box} aria-label="Thumbs-down themes">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h2 className="font-semibold">Why people disliked replies</h2>
        <select aria-label="Thumbs-down period" value={days} onChange={(e) => setDays(Number(e.target.value))} className={`${field} ml-auto py-1`}>{[7, 30, 90].map((n) => <option key={n} value={n}>Last {n} days</option>)}</select>
        <Button onClick={run} disabled={state.busy}>{state.busy ? 'Grouping…' : 'Group comments'}</Button>
      </div>
      <p className="text-xs text-stone-500">One AI request groups the written reasons into themes (cached until a new comment arrives).</p>
      {state.error && <p role="alert" className="mt-2 text-red-600">{state.error}</p>}
      {state.data && (state.data.total === 0 ? <p className="mt-2 text-stone-500">No thumbs-down comments in this period.</p> : (
        <ul className="mt-2 space-y-2" aria-label="Themes">
          {state.data.themes.map((t) => (
            <li key={t.label} className="rounded-lg border border-stone-200 p-2 dark:border-stone-700">
              <div className="flex items-baseline gap-2"><span className="font-medium">{t.label}</span><span className="text-xs text-stone-500">{t.count} of {state.data.total}</span></div>
              {t.fix && <p className="text-xs text-ink-2"><b className="font-medium text-ink">Fix: </b>{t.fix}</p>}
              <ul className="mt-1 list-disc pl-5 text-xs text-stone-600 dark:text-stone-400">{t.examples.map((e) => <li key={e}>“{e}”</li>)}</ul>
            </li>
          ))}
        </ul>
      ))}
    </section>
  );
}

export function LiveRooms() {
  const { data, error, load } = useData('/api/admin/rooms/live');
  useEffect(() => { const id = setInterval(load, 10_000); return () => clearInterval(id); }, [load]);
  return (
    <section className={box} aria-label="Live rooms">
      <h2 className="mb-1 font-semibold">Live rooms <span className="text-xs font-normal text-stone-500">(updates every 10 s; counts only, no titles or messages)</span></h2>
      {error && <p role="alert" className="text-red-600">{error}</p>}
      {data && (!data.rooms.length ? <p className="text-stone-500">No group room was active in the last 24 hours.</p> : (
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead className="text-xs text-stone-500"><tr><th className="py-1">Host</th><th>Members</th><th>Online</th><th>Msgs (1 h)</th><th>AI today</th><th>AI mode</th><th>Last</th></tr></thead>
            <tbody>{data.rooms.map((r) => (
              <tr key={r.id} className="border-t border-stone-100 dark:border-stone-800">
                <td className="py-1">{r.host}{r.replying && <span className="ml-1 animate-pulse text-xs text-lumen-600">replying</span>}</td>
                <td>{r.members}</td><td className={r.online ? 'font-semibold text-emerald-700 dark:text-emerald-400' : ''}>{r.online}</td><td>{r.messagesLastHour}</td>
                <td>{r.aiRepliesToday}{r.aiLimit != null && ` / ${r.aiLimit}`}</td><td>{r.aiMode}</td><td>{time(r.lastMessageAt)}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      ))}
    </section>
  );
}

export function Playground() {
  const [models, setModels] = useState([]);
  const [form, setForm] = useState({ system: 'You are Lumen, a friendly assistant for students in India. Answer clearly and briefly.', systemB: '', message: '', model: '' });
  const [state, setState] = useState({ busy: false, results: null, error: '' });
  useEffect(() => { api('/api/admin/playground').then((r) => setModels(r.models)).catch(() => {}); }, []);
  async function run(e) {
    e.preventDefault();
    setState({ busy: true, results: null, error: '' });
    try {
      const body = { system: form.system, message: form.message, ...(form.systemB.trim() && { systemB: form.systemB }), ...(form.model && { model: form.model }) };
      setState({ busy: false, results: (await api('/api/admin/playground', { method: 'POST', body })).results, error: '' });
    } catch (err) { setState({ busy: false, results: null, error: err.message }); }
  }
  return (
    <section className={box} aria-label="Prompt playground">
      <h2 className="mb-1 font-semibold">Prompt playground</h2>
      <p className="mb-2 text-xs text-stone-500">Try a system prompt (or compare two) on a real model. Nothing is saved; it uses the shared free quota.</p>
      <form onSubmit={run} className="space-y-2">
        <div className="grid gap-2 md:grid-cols-2">
          <textarea required rows={4} value={form.system} onChange={(e) => setForm({ ...form, system: e.target.value })} aria-label="System prompt A" className={`${field} w-full`} />
          <textarea rows={4} value={form.systemB} onChange={(e) => setForm({ ...form, systemB: e.target.value })} placeholder="System prompt B (optional, to compare)" aria-label="System prompt B" className={`${field} w-full`} />
        </div>
        <div className="flex flex-wrap gap-2">
          <input required value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} placeholder="A test message" aria-label="Test message" className={`${field} min-w-0 flex-1`} />
          <select value={form.model} onChange={(e) => setForm({ ...form, model: e.target.value })} aria-label="Model" className={field}>
            <option value="">Main model</option>{models.map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
          <Button type="submit" disabled={state.busy}>{state.busy ? 'Running…' : 'Run'}</Button>
        </div>
      </form>
      {state.error && <p role="alert" className="mt-2 text-red-600">{state.error}</p>}
      {state.results && (
        <div className={`mt-3 grid gap-2 ${state.results.length > 1 ? 'md:grid-cols-2' : ''}`}>
          {state.results.map((r, i) => (
            <div key={i} className="rounded-lg border border-stone-200 p-2 dark:border-stone-700" aria-label={`Playground result ${i ? 'B' : 'A'}`}>
              <div className="mb-1 text-xs text-stone-500">{i ? 'B' : 'A'} · {r.model} · {(r.latencyMs / 1000).toFixed(1)} s · {r.tokens?.output ?? 0} tokens out</div>
              <p className="whitespace-pre-wrap">{r.text}</p>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function ExperimentResult({ id }) {
  const { data, error } = useData(`/api/admin/experiments/${id}`);
  if (error) return <p role="alert" className="text-red-600">{error}</p>;
  if (!data) return <p className="text-stone-500">Loading…</p>;
  return (
    <div className="mt-2" aria-label="Test results">
      <table className="w-full text-left text-xs">
        <thead className="text-stone-500"><tr><th>Variant</th><th>Replies</th><th>Up</th><th>Down</th><th>Liked</th></tr></thead>
        <tbody>{data.variants.map((v) => <tr key={v.key}><td>{v.key} · {v.label}</td><td>{v.replies}</td><td>{v.up}</td><td>{v.down}</td><td className="font-semibold">{pct(v.upRate)}</td></tr>)}</tbody>
      </table>
      <p className={`mt-1 text-xs ${data.verdict.state === 'winner' ? 'font-semibold text-emerald-700 dark:text-emerald-400' : 'text-stone-500'}`}>{data.verdict.text}</p>
    </div>
  );
}

export function Experiments() {
  const { data, error, load } = useData('/api/admin/experiments');
  const [open, setOpen] = useState(null);
  const [msg, setMsg] = useState('');
  const blank = { name: '', personaName: '', variants: [{ label: 'Current', instruction: '' }, { label: '', instruction: '' }] };
  const [form, setForm] = useState(blank);
  const setVariant = (i, patch) => setForm({ ...form, variants: form.variants.map((v, j) => (j === i ? { ...v, ...patch } : v)) });
  async function create(e) {
    e.preventDefault();
    try { await api('/api/admin/experiments', { method: 'POST', body: form }); setForm(blank); setMsg('Test started.'); load(); } catch (err) { setMsg(err.message); }
  }
  async function stop(x) {
    if (!window.confirm(`Stop “${x.name}”? Replies go back to normal.`)) return;
    try { await api(`/api/admin/experiments/${x.id}/stop`, { method: 'POST' }); load(); } catch (err) { setMsg(err.message); }
  }
  return (
    <section className={box} aria-label="A/B tests">
      <h2 className="mb-1 font-semibold">A/B tests</h2>
      <p className="mb-2 text-xs text-stone-500">Each person always gets the same variant. A variant’s instruction is added to their replies’ system prompt; the 👍 rate shows which works better. Not used in rooms, chat modes or temporary chats; answer caching is off for the tested chats while it runs.</p>
      <form onSubmit={create} className="space-y-2 rounded-lg border border-dashed border-stone-300 p-3 dark:border-stone-700" aria-label="New A/B test">
        <div className="flex flex-wrap gap-2">
          <input required minLength={3} maxLength={80} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Test name, e.g. Short answer first" aria-label="Test name" className={`${field} min-w-0 flex-1`} />
          <input maxLength={60} value={form.personaName} onChange={(e) => setForm({ ...form, personaName: e.target.value })} placeholder="Persona name (empty = chats without a persona)" aria-label="Persona name" className={`${field} min-w-0 flex-1`} />
        </div>
        {form.variants.map((v, i) => (
          <div key={i} className="flex flex-wrap gap-2">
            <span className="w-6 pt-2 font-semibold">{'ABC'[i]}</span>
            <input required maxLength={60} value={v.label} onChange={(e) => setVariant(i, { label: e.target.value })} placeholder="Label" aria-label={`Variant ${'ABC'[i]} label`} className={`${field} w-40`} />
            <input maxLength={1500} value={v.instruction} onChange={(e) => setVariant(i, { instruction: e.target.value })} placeholder={i ? 'Extra instruction, e.g. Start with a one-line answer.' : 'Empty = no change (control)'} aria-label={`Variant ${'ABC'[i]} instruction`} className={`${field} min-w-0 flex-1`} />
          </div>
        ))}
        <div className="flex gap-2">
          {form.variants.length < 3 && <Button type="button" variant="ghost" onClick={() => setForm({ ...form, variants: [...form.variants, { label: '', instruction: '' }] })}>+ Variant C</Button>}
          <Button type="submit" className="ml-auto">Start test</Button>
        </div>
      </form>
      {msg && <p role="status" className="mt-2">{msg}</p>}
      {error && <p role="alert" className="mt-2 text-red-600">{error}</p>}
      <ul className="mt-3 space-y-2">
        {data?.experiments.map((x) => (
          <li key={x.id} className="rounded-lg border border-stone-200 p-2 dark:border-stone-700">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{x.name}</span>
              <span className={`rounded-full px-2 text-xs ${x.status === 'running' ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200' : 'bg-stone-100 dark:bg-stone-800'}`}>{x.status}</span>
              <span className="text-xs text-stone-500">{x.personaName ? `persona “${x.personaName}”` : 'chats without a persona'} · {x.variants.map((v) => `${v.key}: ${v.label}`).join(' · ')}</span>
              <Button variant="ghost" className="ml-auto px-2 py-1 text-xs" onClick={() => setOpen(open === x.id ? null : x.id)}>{open === x.id ? 'Hide results' : 'Results'}</Button>
              {x.status === 'running' && <Button variant="ghost" className="px-2 py-1 text-xs text-red-600" onClick={() => stop(x)}>Stop</Button>}
            </div>
            {open === x.id && <ExperimentResult id={x.id} />}
          </li>
        ))}
      </ul>
    </section>
  );
}
