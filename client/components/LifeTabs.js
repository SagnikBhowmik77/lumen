'use client';
import { dateLocale, numLocale } from '@/lib/format';
import { X as XClose } from 'lucide-react';
// Phase U: personal life tools — Money (by chat, charts, budgets), Habits, Trips, Gifts, Medicines.
import { useCallback, useEffect, useState } from 'react';
import { api, API_URL, getToken } from '@/lib/api';
import { Button } from '@/components/ui';

const card = 'rounded-xl border border-line bg-surface-2 p-4';
const input = 'w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm dark:border-stone-700 dark:bg-stone-950';
const select = input.replace('w-full ', '');
const empty = 'rounded-xl border border-dashed border-stone-300 p-6 text-center text-sm text-stone-500 dark:border-stone-700';
const small = 'text-xs text-stone-500';
const LANGS = [['en', 'English'], ['bn', 'বাংলা'], ['hi', 'हिन्दी']];
export const rupees = (paise) => `₹${(paise / 100).toLocaleString(numLocale(), { maximumFractionDigits: 2 })}`;
const todayIso = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
const shift = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const monthName = (m) => new Date(`${m}-15T12:00:00Z`).toLocaleDateString(dateLocale(), { month: 'long', year: 'numeric' });
const shiftMonth = (m, n) => { const [y, mo] = m.split('-').map(Number); const d = new Date(Date.UTC(y, mo - 1 + n, 1)); return d.toISOString().slice(0, 7); };
const CAT = { food: '🍛', groceries: '🛒', travel: '🛺', shopping: '🛍', bills: '💡', rent: '🏠', health: '💊', education: '📚', entertainment: '🎬', gifts: '🎁', other: '•', total: 'Σ' };
const CATS = Object.keys(CAT).filter((c) => c !== 'total');
const COLORS = ['#f59e0b', '#14b8a6', '#8b5cf6', '#f43f5e', '#0ea5e9', '#22c55e', '#eab308', '#ec4899', '#64748b', '#a855f7', '#94a3b8'];

// ---------------------------------------------------------------------------------------------
// Charts (plain SVG)

function CategoryBars({ rows, total }) {
  if (!rows.length) return null;
  const max = Math.max(...rows.map((r) => r.amount));
  return (
    <ul className="space-y-1.5" aria-label="Spending by category">
      {rows.map((r, i) => (
        <li key={r.category} className="text-sm">
          <div className="flex justify-between"><span>{CAT[r.category]} {r.category}</span><span>{rupees(r.amount)} <span className={small}>{Math.round((r.amount / total) * 100)}%</span></span></div>
          <svg viewBox="0 0 100 4" preserveAspectRatio="none" className="h-2 w-full" aria-hidden="true">
            <rect width="100" height="4" rx="2" className="fill-stone-100 dark:fill-stone-800" />
            <rect width={Math.max(2, (r.amount / max) * 100)} height="4" rx="2" fill={COLORS[i % COLORS.length]} />
          </svg>
        </li>
      ))}
    </ul>
  );
}

function DayBars({ month, byDay }) {
  const days = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).getUTCDate();
  const by = new Map(byDay.map((d) => [d.date, d.amount]));
  const max = Math.max(1, ...byDay.map((d) => d.amount));
  const w = 100 / days;
  return (
    <figure aria-label="Spending by day">
      <svg viewBox="0 0 100 40" preserveAspectRatio="none" className="h-28 w-full" role="img" aria-label={`Daily spending in ${monthName(month)}`}>
        {Array.from({ length: days }, (_, i) => {
          const date = `${month}-${String(i + 1).padStart(2, '0')}`;
          const v = by.get(date) ?? 0;
          const h = (v / max) * 36;
          return <rect key={date} x={i * w + w * 0.15} y={38 - h} width={w * 0.7} height={Math.max(v ? 0.6 : 0, h)} rx="0.4" className="fill-lumen-500"><title>{`${date}: ${rupees(v)}`}</title></rect>;
        })}
        <line x1="0" y1="38.2" x2="100" y2="38.2" className="stroke-stone-300 dark:stroke-stone-700" strokeWidth="0.3" />
      </svg>
      <figcaption className={`${small} flex justify-between`}><span>1</span><span>{days}</span></figcaption>
    </figure>
  );
}

// ---------------------------------------------------------------------------------------------
// Money

export function MoneyTab() {
  const [month, setMonth] = useState(todayIso().slice(0, 7));
  const [summary, setSummary] = useState(null);
  const [expenses, setExpenses] = useState([]);
  const [text, setText] = useState('');
  const [log, setLog] = useState([]);
  const [busy, setBusy] = useState(false);
  const [budget, setBudget] = useState({ category: 'total', amount: '' });
  const [msg, setMsg] = useState('');
  const load = useCallback(() => {
    api(`/api/life/money/summary?month=${month}`).then(setSummary).catch((e) => setMsg(e.message));
    api(`/api/life/money/expenses?month=${month}`).then((r) => setExpenses(r.expenses)).catch(() => {});
  }, [month]);
  useEffect(() => { load(); }, [load]);

  async function send(e) {
    e.preventDefault();
    const said = text.trim();
    if (!said) return;
    setBusy(true); setText('');
    setLog((l) => [...l, { who: 'me', text: said }]);
    try { const r = await api('/api/life/money/chat', { method: 'POST', body: { text: said } }); setLog((l) => [...l, { who: 'lumen', text: r.reply }]); if (r.saved.length) load(); } catch (err) { setLog((l) => [...l, { who: 'lumen', text: err.message }]); } finally { setBusy(false); }
  }
  async function remove(id) {
    try { await api(`/api/life/money/expenses/${id}`, { method: 'DELETE' }); load(); } catch (err) { setMsg(err.message); }
  }
  async function saveBudget(e) {
    e.preventDefault();
    try { await api('/api/life/money/budgets', { method: 'PUT', body: { category: budget.category, amount: Number(budget.amount) || 0 } }); setBudget({ ...budget, amount: '' }); load(); } catch (err) { setMsg(err.message); }
  }
  async function exportCsv() {
    const r = await fetch(`${API_URL}/api/life/money/export?month=${month}`, { headers: { authorization: `Bearer ${getToken()}` } });
    if (!r.ok) { setMsg('Could not export'); return; }
    const url = URL.createObjectURL(await r.blob());
    Object.assign(document.createElement('a'), { href: url, download: `lumen-expenses-${month}.csv` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <div aria-label="Money" className="space-y-3">
      <section className={`${card} space-y-2`} aria-label="Money chat">
        <h2 className="font-semibold">💬 Tell me what you spent</h2>
        <div className="max-h-56 space-y-1 overflow-y-auto" aria-live="polite">
          {log.length === 0 && <p className={small}>e.g. “lunch 200, auto 60”, “বাজার ৪৫০ টাকা গতকাল”, “दूध 56 रुपये” — or ask “how much on food this month?”</p>}
          {log.map((l, i) => <p key={i} className={`w-fit max-w-[85%] rounded-2xl px-3 py-1.5 text-sm ${l.who === 'me' ? 'ml-auto bg-lumen-100 dark:bg-lumen-700/30' : 'bg-stone-100 dark:bg-stone-800'}`}>{l.text}</p>)}
        </div>
        <form onSubmit={send} className="flex gap-2">
          <input aria-label="What you spent" value={text} onChange={(e) => setText(e.target.value)} maxLength={400} placeholder="spent 250 on lunch" className={`${input} min-w-0 flex-1`} />
          <Button type="submit" disabled={busy}>{busy ? '…' : 'Send'}</Button>
        </form>
      </section>
      {msg && <p role="status" className="text-sm">{msg}</p>}
      <section className={`${card} space-y-3`} aria-label="This month">
        <div className="flex items-center gap-2">
          <button type="button" aria-label="Previous month" onClick={() => setMonth(shiftMonth(month, -1))} className="px-2">‹</button>
          <h2 className="font-semibold">{monthName(month)}</h2>
          <button type="button" aria-label="Next month" disabled={month >= todayIso().slice(0, 7)} onClick={() => setMonth(shiftMonth(month, 1))} className="px-2 disabled:opacity-30">›</button>
          <span className="ml-auto text-lg font-semibold" aria-label="Month total">{summary ? rupees(summary.total) : '…'}</span>
        </div>
        {summary && summary.count === 0 ? <p className={empty}>Nothing recorded this month.</p> : summary && (
          <>
            <DayBars month={month} byDay={summary.byDay} />
            <CategoryBars rows={summary.byCategory} total={summary.total} />
          </>
        )}
        <div className="flex justify-end"><button type="button" className="text-sm underline" onClick={exportCsv}>⬇ Download as CSV</button></div>
      </section>
      <section className={`${card} space-y-2`} aria-label="Budgets">
        <h2 className="font-semibold">🎯 Monthly budgets</h2>
        {summary?.budgets.map((b) => {
          const pct = Math.round((b.spent / b.amount) * 100);
          return (
            <div key={b.category} className="text-sm">
              <div className="flex justify-between"><span>{CAT[b.category]} {b.category === 'total' ? 'Everything' : b.category}</span><span className={pct >= 100 ? 'font-semibold text-red-600' : pct >= 80 ? 'text-amber-600' : ''}>{rupees(b.spent)} / {rupees(b.amount)} ({pct}%)</span></div>
              <div className="h-2 overflow-hidden rounded bg-stone-100 dark:bg-stone-800"><div className={`h-full ${pct >= 100 ? 'bg-red-500' : pct >= 80 ? 'bg-amber-500' : 'bg-green-500'}`} style={{ width: `${Math.min(100, pct)}%` }} /></div>
            </div>
          );
        })}
        <form onSubmit={saveBudget} className="flex flex-wrap gap-2">
          <select aria-label="Budget for" value={budget.category} onChange={(e) => setBudget({ ...budget, category: e.target.value })} className={select}>{['total', ...CATS].map((c) => <option key={c} value={c}>{c === 'total' ? 'Everything' : c}</option>)}</select>
          <input aria-label="Budget amount" type="number" min={0} value={budget.amount} onChange={(e) => setBudget({ ...budget, amount: e.target.value })} placeholder="₹ a month (0 removes)" className={`${select} w-44`} />
          <Button type="submit" variant="outline">Set</Button>
        </form>
        <p className={small}>You get a notification at 80% and 100%.</p>
      </section>
      {expenses.length > 0 && (
        <section className={card} aria-label="Expenses">
          <h2 className="mb-1 font-semibold">Entries</h2>
          <ul className="divide-y divide-stone-100 text-sm dark:divide-stone-800">
            {expenses.map((e) => (
              <li key={e.id} className="flex items-center gap-2 py-1">
                <span className="w-20 text-stone-500">{e.date.slice(5)}</span><span>{CAT[e.category]}</span><span className="min-w-0 flex-1 truncate">{e.note || e.category}</span>
                <b>{rupees(e.amount)}</b><button type="button" className="text-red-600" aria-label={`Delete ${e.note || e.category} ${rupees(e.amount)}`} onClick={() => remove(e.id)}><XClose aria-hidden className="h-4 w-4" /></button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Habits

export function HabitsTab() {
  const [list, setList] = useState(null);
  const [form, setForm] = useState({ name: '', emoji: '✅', remindAt: '' });
  const [msg, setMsg] = useState('');
  useEffect(() => { api('/api/life/habits').then((r) => setList(r.habits)).catch((e) => setMsg(e.message)); }, []);
  const put = (h) => setList((l) => l.map((x) => (x.id === h.id ? h : x)));

  async function add(e) {
    e.preventDefault();
    try { const r = await api('/api/life/habits', { method: 'POST', body: { name: form.name, emoji: form.emoji || '✅', remindAt: form.remindAt || null } }); setList((l) => [...(l ?? []), r.habit]); setForm({ name: '', emoji: '✅', remindAt: '' }); } catch (err) { setMsg(err.message); }
  }
  async function toggle(h) {
    const doneNow = !h.doneToday;
    put({ ...h, doneToday: doneNow }); // shows at once
    try { put((await api(`/api/life/habits/${h.id}/check`, { method: 'POST', body: { date: todayIso(), done: doneNow } })).habit); } catch (err) { setMsg(err.message); put(h); }
  }
  async function archive(h) {
    try { put((await api(`/api/life/habits/${h.id}`, { method: 'PATCH', body: { archived: !h.archived } })).habit); } catch (err) { setMsg(err.message); }
  }
  async function remove(h) {
    if (!window.confirm(`Delete “${h.name}” and its history?`)) return;
    try { await api(`/api/life/habits/${h.id}`, { method: 'DELETE' }); setList((l) => l.filter((x) => x.id !== h.id)); } catch (err) { setMsg(err.message); }
  }
  const today = todayIso();
  const grid = Array.from({ length: 56 }, (_, i) => shift(today, i - 55));

  return (
    <div aria-label="Habits" className="space-y-3">
      <form onSubmit={add} className={`${card} flex flex-wrap items-end gap-2`}>
        <label className="text-sm">Emoji<input aria-label="Habit emoji" value={form.emoji} maxLength={8} onChange={(e) => setForm({ ...form, emoji: e.target.value })} className={`${select} block w-16`} /></label>
        <label className="min-w-0 flex-1 text-sm">New habit<input aria-label="Habit name" required maxLength={60} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Read 20 pages" className={input} /></label>
        <label className="text-sm">Remind me at<input aria-label="Reminder time" type="time" value={form.remindAt} onChange={(e) => setForm({ ...form, remindAt: e.target.value })} className={`${select} block`} /></label>
        <Button type="submit">Add</Button>
      </form>
      {msg && <p role="status" className="text-sm">{msg}</p>}
      {list === null ? <p className={small}>Loading…</p> : list.length === 0 ? <p className={empty}>No habits yet. Start with one small thing.</p> : (
        <ul className="space-y-2">
          {list.map((h) => (
            <li key={h.id} className={`${card} space-y-2 ${h.archived ? 'opacity-60' : ''}`} aria-label={h.name}>
              <div className="flex items-center gap-3">
                <button type="button" onClick={() => toggle(h)} aria-pressed={h.doneToday} aria-label={`${h.name} done today`} disabled={h.archived}
                  className={`grid h-11 w-11 shrink-0 place-items-center rounded-full border-2 text-xl ${h.doneToday ? 'border-green-500 bg-green-500 text-white' : 'border-stone-300 dark:border-stone-700'}`}>{h.doneToday ? '✓' : h.emoji}</button>
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{h.emoji} {h.name}</p>
                  <p className={small}>🔥 {h.streak} day streak · {h.total} done{h.remindAt ? ` · reminder ${h.remindAt}` : ''}</p>
                </div>
                <button type="button" className="text-xs underline" onClick={() => archive(h)}>{h.archived ? 'Restore' : 'Pause'}</button>
                <button type="button" className="text-xs text-red-600 underline" onClick={() => remove(h)} aria-label={`Delete ${h.name}`}>Delete</button>
              </div>
              <div className="grid grid-flow-col grid-rows-7 gap-0.5" style={{ gridTemplateColumns: 'repeat(8, minmax(0, 1fr))' }} aria-label={`${h.name}: last 8 weeks`}>
                {grid.map((d) => <span key={d} title={d} className={`h-3 rounded-sm ${h.last60.includes(d) ? 'bg-green-500' : 'bg-stone-100 dark:bg-stone-800'} ${d === today ? 'ring-1 ring-lumen-500' : ''}`} />)}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Trips

function TripView({ trip }) {
  const p = trip.plan;
  const budget = trip.budget / 100;
  return (
    <section className={`${card} space-y-3`} aria-label={`Trip: ${trip.destination}`}>
      <div><h2 className="font-semibold">🧳 {p.title || trip.destination}</h2><p className="text-sm">{p.summary}</p></div>
      <div aria-label="Trip budget">
        <h3 className="text-sm font-semibold">Budget for {trip.people} {trip.people === 1 ? 'person' : 'people'}</h3>
        <table className="w-full text-sm"><tbody>
          {Object.entries(p.budget).map(([k, v]) => <tr key={k}><td className="capitalize">{k}</td><td className="text-right">₹{v.toLocaleString(numLocale())}</td></tr>)}
          <tr className="border-t border-stone-200 font-semibold dark:border-stone-700"><td>Planned</td><td className="text-right">₹{p.planned.toLocaleString(numLocale())}</td></tr>
          <tr><td>Your budget</td><td className="text-right">₹{budget.toLocaleString(numLocale())}</td></tr>
        </tbody></table>
        <p className={`text-sm font-medium ${p.overBudget ? 'text-red-600' : 'text-green-700 dark:text-green-400'}`}>{p.overBudget ? `₹${(-p.difference).toLocaleString(numLocale())} over your budget` : `₹${p.difference.toLocaleString(numLocale())} to spare`}</p>
        {trip.spent > 0 && <p className={small}>Spent so far: {rupees(trip.spent)}</p>}
      </div>
      {p.weather && (
        <div aria-label="Weather"><h3 className="text-sm font-semibold">Weather ({p.weather.place})</h3>
          <p className="text-sm">{p.weather.days.map((d) => `${d.date.slice(5)}: ${Math.round(d.min)}–${Math.round(d.max)}°C${d.rainChance != null ? `, rain ${d.rainChance}%` : ''}`).join(' · ')}</p>
          <p className={small}>From <a className="underline" href={p.weather.source.url} target="_blank" rel="noopener noreferrer">{p.weather.source.name}</a>.</p></div>
      )}
      <ol className="space-y-2">{p.days.map((d) => (
        <li key={d.day}><h3 className="text-sm font-semibold">Day {d.day}: {d.title}</h3>
          <ul className="list-disc pl-5 text-sm">{d.items.map((it, i) => <li key={i}><b>{it.time}</b>: {it.what}{it.cost ? <span className={small}> · ~₹{it.cost.toLocaleString(numLocale())}</span> : null}</li>)}</ul></li>
      ))}</ol>
      {p.tips?.length > 0 && <div><h3 className="text-sm font-semibold">Tips</h3><ul className="list-disc pl-5 text-sm">{p.tips.map((x, i) => <li key={i}>{x}</li>)}</ul></div>}
      {p.packing?.length > 0 && <div><h3 className="text-sm font-semibold">Pack</h3><p className="text-sm">{p.packing.join(' · ')}</p></div>}
      <p className={small}>Costs are estimates from the AI; check prices before you book.</p>
    </section>
  );
}

export function TripsTab() {
  const [f, setF] = useState({ destination: '', from: '', startDate: '', days: 3, people: 2, budget: 15000, style: 'comfort', interests: '', language: 'en' });
  const [list, setList] = useState([]);
  const [open, setOpen] = useState(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  useEffect(() => { api('/api/life/trips').then((r) => setList(r.trips)).catch(() => {}); }, []);
  const set = (patch) => setF((cur) => ({ ...cur, ...patch }));
  async function plan(e) {
    e.preventDefault();
    setBusy(true); setMsg('');
    try { const r = await api('/api/life/trips', { method: 'POST', body: { ...f, startDate: f.startDate || null, days: Number(f.days), people: Number(f.people), budget: Number(f.budget) } }); setOpen(r.trip); setList((l) => [r.trip, ...l]); } catch (err) { setMsg(err.message); } finally { setBusy(false); }
  }
  async function remove(id) {
    if (!window.confirm('Delete this trip plan? Money you logged stays in Money.')) return;
    try { await api(`/api/life/trips/${id}`, { method: 'DELETE' }); setList((l) => l.filter((x) => x.id !== id)); if (open?.id === id) setOpen(null); } catch (err) { setMsg(err.message); }
  }
  return (
    <div aria-label="Trips" className="space-y-3">
      <form onSubmit={plan} className={`${card} space-y-2`}>
        <h2 className="font-semibold">🧳 Plan a trip within a budget</h2>
        <div className="grid gap-2 sm:grid-cols-2">
          <input aria-label="Where to" required minLength={2} maxLength={80} value={f.destination} onChange={(e) => set({ destination: e.target.value })} placeholder="Where to, e.g. Darjeeling" className={input} />
          <input aria-label="From" maxLength={80} value={f.from} onChange={(e) => set({ from: e.target.value })} placeholder="From (optional), e.g. Kolkata" className={input} />
          <label className="text-sm">Start date (optional)<input aria-label="Start date" type="date" min={todayIso()} value={f.startDate} onChange={(e) => set({ startDate: e.target.value })} className={input} /></label>
          <div className="grid grid-cols-2 gap-2">
            <label className="text-sm">Days<input aria-label="Days" type="number" min={1} max={21} value={f.days} onChange={(e) => set({ days: e.target.value })} className={input} /></label>
            <label className="text-sm">People<input aria-label="People" type="number" min={1} max={20} value={f.people} onChange={(e) => set({ people: e.target.value })} className={input} /></label>
          </div>
          <label className="text-sm">Total budget (₹)<input aria-label="Total budget" type="number" min={500} required value={f.budget} onChange={(e) => set({ budget: e.target.value })} className={input} /></label>
          <label className="text-sm">Style<select aria-label="Style" value={f.style} onChange={(e) => set({ style: e.target.value })} className={input}><option value="budget">Budget</option><option value="comfort">Comfort</option><option value="luxury">Luxury</option></select></label>
        </div>
        <input aria-label="Interests" maxLength={200} value={f.interests} onChange={(e) => set({ interests: e.target.value })} placeholder="Interests (optional): tea gardens, food, trekking…" className={input} />
        <div className="flex items-center gap-2">
          <select aria-label="Plan language" value={f.language} onChange={(e) => set({ language: e.target.value })} className={select}>{LANGS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
          <Button type="submit" disabled={busy}>{busy ? 'Planning…' : 'Plan it'}</Button>
        </div>
      </form>
      {msg && <p role="status" className="text-sm">{msg}</p>}
      {open && <TripView trip={open} />}
      {list.length > 0 && (
        <section className={card} aria-label="My trips"><h2 className="mb-1 font-semibold">My trips</h2>
          <ul className="space-y-1 text-sm">{list.map((t) => (
            <li key={t.id} className="flex items-center gap-2"><button type="button" className="min-w-0 flex-1 truncate text-left underline" onClick={() => setOpen(t)}>{t.plan.title || t.destination}</button>
              <span className={small}>{t.days} days · ₹{(t.budget / 100).toLocaleString(numLocale())}</span>
              <button type="button" className="text-red-600 underline" onClick={() => remove(t.id)} aria-label={`Delete trip ${t.destination}`}>Delete</button></li>
          ))}</ul>
        </section>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Gifts

export function GiftsTab() {
  const [f, setF] = useState({ forWhom: '', age: '', occasion: '', interests: '', min: 500, max: 2000, language: 'en' });
  const [res, setRes] = useState(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const set = (patch) => setF((cur) => ({ ...cur, ...patch }));
  async function go(e) {
    e.preventDefault();
    setBusy(true); setMsg('');
    try { setRes(await api('/api/life/gifts', { method: 'POST', body: { ...f, age: f.age ? Number(f.age) : null, min: Number(f.min), max: Number(f.max) } })); } catch (err) { setMsg(err.message); } finally { setBusy(false); }
  }
  return (
    <div aria-label="Gifts" className="space-y-3">
      <form onSubmit={go} className={`${card} space-y-2`}>
        <h2 className="font-semibold">🎁 Gift ideas</h2>
        <div className="grid gap-2 sm:grid-cols-2">
          <input aria-label="For whom" required minLength={2} maxLength={80} value={f.forWhom} onChange={(e) => set({ forWhom: e.target.value })} placeholder="For whom, e.g. my grandmother" className={input} />
          <input aria-label="Occasion" required minLength={2} maxLength={80} value={f.occasion} onChange={(e) => set({ occasion: e.target.value })} placeholder="Occasion, e.g. birthday, Rakhi" className={input} />
          <input aria-label="Their age" type="number" min={0} max={120} value={f.age} onChange={(e) => set({ age: e.target.value })} placeholder="Age (optional)" className={input} />
          <input aria-label="What they like" maxLength={200} value={f.interests} onChange={(e) => set({ interests: e.target.value })} placeholder="What they like (optional)" className={input} />
          <label className="text-sm">From ₹<input aria-label="Lowest price" type="number" min={0} value={f.min} onChange={(e) => set({ min: e.target.value })} className={input} /></label>
          <label className="text-sm">Up to ₹<input aria-label="Highest price" type="number" min={50} value={f.max} onChange={(e) => set({ max: e.target.value })} className={input} /></label>
        </div>
        <div className="flex items-center gap-2">
          <select aria-label="Ideas language" value={f.language} onChange={(e) => set({ language: e.target.value })} className={select}>{LANGS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
          <Button type="submit" disabled={busy}>{busy ? 'Thinking…' : 'Suggest gifts'}</Button>
        </div>
      </form>
      {msg && <p role="status" className="text-sm">{msg}</p>}
      {res && (
        <section aria-label="Gift ideas" className="grid gap-2 sm:grid-cols-2">
          {res.ideas.map((i, n) => (
            <div key={n} className={card}>
              <p className="font-medium">{i.diy ? '✂️' : '🎁'} {i.name}</p>
              <p className="text-sm">{i.why}</p>
              <p className={small}>₹{i.priceMin.toLocaleString(numLocale())}–₹{i.priceMax.toLocaleString(numLocale())}{i.where ? ` · ${i.where}` : ''}</p>
            </div>
          ))}
          <p className={`${small} sm:col-span-2`}>{res.note}</p>
        </section>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Medicines

export function MedicinesTab() {
  const [list, setList] = useState(null);
  const [day, setDay] = useState(null);
  const [note, setNote] = useState('');
  const [f, setF] = useState({ name: '', dose: '', times: ['08:00'], endDate: '', notes: '' });
  const [msg, setMsg] = useState('');
  const load = useCallback(() => {
    api('/api/life/medicines').then((r) => { setList(r.medicines); setNote(r.note); }).catch((e) => setMsg(e.message));
    api('/api/life/medicines/day').then(setDay).catch(() => {});
  }, []);
  useEffect(() => { load(); }, [load]);
  const set = (patch) => setF((cur) => ({ ...cur, ...patch }));

  async function add(e) {
    e.preventDefault();
    try { await api('/api/life/medicines', { method: 'POST', body: { name: f.name, dose: f.dose, times: f.times.filter(Boolean), endDate: f.endDate || null, notes: f.notes } }); setF({ name: '', dose: '', times: ['08:00'], endDate: '', notes: '' }); load(); } catch (err) { setMsg(err.message); }
  }
  async function taken(d) {
    setDay((cur) => ({ ...cur, doses: cur.doses.map((x) => (x === d ? { ...x, taken: !d.taken } : x)) }));
    try { setDay(await api(`/api/life/medicines/${d.medicineId}/taken`, { method: 'POST', body: { date: day.date, time: d.time, taken: !d.taken } })); } catch (err) { setMsg(err.message); load(); }
  }
  async function pause(m) {
    try { await api(`/api/life/medicines/${m.id}`, { method: 'PATCH', body: { paused: !m.paused } }); load(); } catch (err) { setMsg(err.message); }
  }
  async function remove(m) {
    if (!window.confirm(`Stop reminders for ${m.name} and delete it?`)) return;
    try { await api(`/api/life/medicines/${m.id}`, { method: 'DELETE' }); load(); } catch (err) { setMsg(err.message); }
  }

  return (
    <div aria-label="Medicines" className="space-y-3">
      <p role="note" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm dark:border-amber-700 dark:bg-amber-900/20">⚕️ {note || 'Lumen only reminds you. Follow your doctor\'s prescription.'}</p>
      {msg && <p role="status" className="text-sm">{msg}</p>}
      {day && day.doses.length > 0 && (
        <section className={card} aria-label="Today's doses">
          <h2 className="mb-1 font-semibold">💊 Today</h2>
          <ul className="space-y-1">{day.doses.map((d) => (
            <li key={`${d.medicineId}-${d.time}`}><label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={d.taken} onChange={() => taken(d)} aria-label={`${d.name} at ${d.time} taken`} />
              <span className="w-12 font-mono">{d.time}</span><span className={d.taken ? 'text-stone-400 line-through' : ''}>{d.name}{d.dose ? ` — ${d.dose}` : ''}</span>
            </label></li>
          ))}</ul>
        </section>
      )}
      <form onSubmit={add} className={`${card} space-y-2`}>
        <h2 className="font-semibold">Add a medicine reminder</h2>
        <div className="grid gap-2 sm:grid-cols-2">
          <input aria-label="Medicine name" required maxLength={80} value={f.name} onChange={(e) => set({ name: e.target.value })} placeholder="Name, as on the prescription" className={input} />
          <input aria-label="Dose as prescribed" maxLength={80} value={f.dose} onChange={(e) => set({ dose: e.target.value })} placeholder="Dose as your doctor wrote it (optional)" className={input} />
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm"><span>Times</span>
          {f.times.map((tm, i) => (
            <span key={i} className="flex items-center gap-1">
              <input aria-label={`Time ${i + 1}`} type="time" required value={tm} onChange={(e) => set({ times: f.times.map((x, j) => (j === i ? e.target.value : x)) })} className={select} />
              {f.times.length > 1 && <button type="button" aria-label={`Remove time ${i + 1}`} onClick={() => set({ times: f.times.filter((_, j) => j !== i) })}><XClose aria-hidden className="h-4 w-4" /></button>}
            </span>
          ))}
          {f.times.length < 6 && <button type="button" className="underline" onClick={() => set({ times: [...f.times, '20:00'] })}>＋ time</button>}
        </div>
        <label className="text-sm">Until (optional)<input aria-label="Until" type="date" min={todayIso()} value={f.endDate} onChange={(e) => set({ endDate: e.target.value })} className={`${select} ml-2`} /></label>
        <Button type="submit">Add reminder</Button>
      </form>
      {list === null ? <p className={small}>Loading…</p> : list.length === 0 ? <p className={empty}>No medicine reminders.</p> : (
        <ul className="space-y-2">{list.map((m) => (
          <li key={m.id} className={`${card} flex items-center gap-2 ${m.paused ? 'opacity-60' : ''}`} aria-label={m.name}>
            <div className="min-w-0 flex-1">
              <p className="font-medium">💊 {m.name}{m.dose && <span className="font-normal"> — {m.dose}</span>}</p>
              <p className={small}>{m.times.join(', ')}{m.endDate ? ` · until ${m.endDate}` : ''} · {m.paused ? 'paused' : m.next ? `next ${m.next.date === todayIso() ? 'today' : m.next.date} ${m.next.time}` : 'finished'}</p>
            </div>
            <button type="button" className="text-xs underline" onClick={() => pause(m)}>{m.paused ? 'Resume' : 'Pause'}</button>
            <button type="button" className="text-xs text-red-600 underline" onClick={() => remove(m)} aria-label={`Delete ${m.name}`}>Delete</button>
          </li>
        ))}</ul>
      )}
    </div>
  );
}
