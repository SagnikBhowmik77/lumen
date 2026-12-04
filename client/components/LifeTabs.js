'use client';
import { dateLocale, numLocale } from '@/lib/format';
import { CircleCheckBig, Download, Gift, MessageCircle, Pill, Plane, Target, X as XClose } from 'lucide-react';
// Phase U: personal life tools — Money (by chat, charts, budgets), Habits, Trips, Gifts, Medicines.
// Each tab: what you type on the left, what it adds up to on the right.
import { useCallback, useEffect, useState } from 'react';
import { api, API_URL, getToken } from '@/lib/api';
import { Button, cn } from '@/components/ui';
import { ExampleCard, Examples, Panel, PromptChips, SectionHead, StageEmpty, ToolLayout, field, fieldLabel, muted, tile } from './ToolKit';

const box = 'rounded-2xl border border-line bg-surface-2 p-5 shadow-xs';
const select = field.replace('w-full ', '');
const LANGS = [['en', 'English'], ['bn', 'বাংলা'], ['hi', 'हिन्दी']];
export const rupees = (paise) => `₹${(paise / 100).toLocaleString(numLocale(), { maximumFractionDigits: 2 })}`;
const todayIso = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
const shift = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const monthName = (m) => new Date(`${m}-15T12:00:00Z`).toLocaleDateString(dateLocale(), { month: 'long', year: 'numeric' });
const shiftMonth = (m, n) => { const [y, mo] = m.split('-').map(Number); const d = new Date(Date.UTC(y, mo - 1 + n, 1)); return d.toISOString().slice(0, 7); };
const CAT = { food: '🍛', groceries: '🛒', travel: '🛺', shopping: '🛍', bills: '💡', rent: '🏠', health: '💊', education: '📚', entertainment: '🎬', gifts: '🎁', other: '•', total: 'Σ' };
const CATS = Object.keys(CAT).filter((c) => c !== 'total');
const COLORS = ['#f59e0b', '#14b8a6', '#8b5cf6', '#f43f5e', '#0ea5e9', '#22c55e', '#eab308', '#ec4899', '#64748b', '#a855f7', '#94a3b8'];

function Status({ msg }) {
  return msg ? <p role="status" className="rounded-xl border border-line bg-surface-2 px-4 py-2.5 text-sm text-ink-2">{msg}</p> : null;
}

// ---------------------------------------------------------------------------------------------
// Charts (plain SVG)

function CategoryBars({ rows, total }) {
  if (!rows.length) return null;
  const max = Math.max(...rows.map((r) => r.amount));
  return (
    <ul className="space-y-2.5" aria-label="Spending by category">
      {rows.map((r, i) => (
        <li key={r.category} className="text-sm">
          <div className="mb-1 flex justify-between text-ink-2"><span>{CAT[r.category]} {r.category}</span><span className="tabular text-ink">{rupees(r.amount)} <span className={muted}>{Math.round((r.amount / total) * 100)}%</span></span></div>
          <svg viewBox="0 0 100 4" preserveAspectRatio="none" className="h-2 w-full" aria-hidden="true">
            <rect width="100" height="4" rx="2" className="fill-ink/10" />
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
      <svg viewBox="0 0 100 40" preserveAspectRatio="none" className="h-40 w-full xl:h-48" role="img" aria-label={`Daily spending in ${monthName(month)}`}>
        {Array.from({ length: days }, (_, i) => {
          const date = `${month}-${String(i + 1).padStart(2, '0')}`;
          const v = by.get(date) ?? 0;
          const h = (v / max) * 36;
          return <rect key={date} x={i * w + w * 0.15} y={38 - h} width={w * 0.7} height={Math.max(v ? 0.6 : 0, h)} rx="0.4" className="fill-lumen-500"><title>{`${date}: ${rupees(v)}`}</title></rect>;
        })}
        <line x1="0" y1="38.2" x2="100" y2="38.2" className="stroke-ink/20" strokeWidth="0.3" />
      </svg>
      <figcaption className={cn(muted, 'flex justify-between')}><span>1</span><span>{days}</span></figcaption>
    </figure>
  );
}

// ---------------------------------------------------------------------------------------------
// Money

const MONEY_IDEAS = ['lunch 200, auto 60', 'বাজার ৪৫০ টাকা গতকাল', 'दूध 56 रुपये', 'how much on food this month?'];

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

  const controls = (
    <>
      <section className={box} aria-label="Money chat">
        <div className="mb-4 flex items-center gap-2.5">
          <span aria-hidden className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-lumen-500/10 text-lumen-600 dark:text-lumen-400"><MessageCircle className="h-4 w-4" /></span>
          <h2 className="text-[0.95rem] font-semibold tracking-[-0.01em] text-ink">Tell me what you spent</h2>
        </div>
        <div className="max-h-64 space-y-1.5 overflow-y-auto" aria-live="polite">
          {log.map((l, i) => <p key={i} className={cn('w-fit max-w-[85%] rounded-2xl px-3 py-1.5 text-sm', l.who === 'me' ? 'ml-auto bg-lumen-500/15 text-ink' : 'bg-surface-1 text-ink-2')}>{l.text}</p>)}
        </div>
        <form onSubmit={send} className={cn('flex gap-2', log.length > 0 && 'mt-3')}>
          <input aria-label="What you spent" value={text} onChange={(e) => setText(e.target.value)} maxLength={400} placeholder="spent 250 on lunch" className={`${field} min-w-0 flex-1`} />
          <Button type="submit" disabled={busy}>{busy ? '…' : 'Send'}</Button>
        </form>
        {log.length === 0 && <div className="mt-4"><PromptChips label="Write it any way, in any language" prompts={MONEY_IDEAS} onPick={setText} /></div>}
      </section>
      <section className={box} aria-label="Budgets">
        <div className="mb-4 flex items-center gap-2.5">
          <span aria-hidden className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-lumen-500/10 text-lumen-600 dark:text-lumen-400"><Target className="h-4 w-4" /></span>
          <h2 className="text-[0.95rem] font-semibold tracking-[-0.01em] text-ink">Monthly budgets</h2>
        </div>
        <div className="space-y-3">
          {summary?.budgets.map((b) => {
            const pct = Math.round((b.spent / b.amount) * 100);
            return (
              <div key={b.category} className="text-sm">
                <div className="mb-1 flex justify-between text-ink-2"><span>{CAT[b.category]} {b.category === 'total' ? 'Everything' : b.category}</span><span className={cn('tabular', pct >= 100 ? 'font-semibold text-danger' : pct >= 80 ? 'text-warning' : 'text-ink')}>{rupees(b.spent)} / {rupees(b.amount)} ({pct}%)</span></div>
                <div className="h-2 overflow-hidden rounded-full bg-ink/10"><div className={cn('h-full rounded-full', pct >= 100 ? 'bg-danger' : pct >= 80 ? 'bg-warning' : 'bg-success')} style={{ width: `${Math.min(100, pct)}%` }} /></div>
              </div>
            );
          })}
          <form onSubmit={saveBudget} className="flex flex-wrap gap-2">
            <select aria-label="Budget for" value={budget.category} onChange={(e) => setBudget({ ...budget, category: e.target.value })} className={select}>{['total', ...CATS].map((c) => <option key={c} value={c}>{c === 'total' ? 'Everything' : c}</option>)}</select>
            <input aria-label="Budget amount" type="number" min={0} value={budget.amount} onChange={(e) => setBudget({ ...budget, amount: e.target.value })} placeholder="₹ a month (0 removes)" className={`${field} w-auto min-w-0 flex-1`} />
            <Button type="submit" variant="outline">Set</Button>
          </form>
          <p className={muted}>You get a notification at 80% and 100%.</p>
        </div>
      </section>
    </>
  );

  return (
    <div aria-label="Money">
      <ToolLayout controls={controls}>
        <Status msg={msg} />
        <section className={box} aria-label="This month">
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <button type="button" aria-label="Previous month" onClick={() => setMonth(shiftMonth(month, -1))} className="grid h-8 w-8 place-items-center rounded-lg text-ink-2 hover:bg-ink/[0.05]">‹</button>
            <h2 className="font-semibold text-ink">{monthName(month)}</h2>
            <button type="button" aria-label="Next month" disabled={month >= todayIso().slice(0, 7)} onClick={() => setMonth(shiftMonth(month, 1))} className="grid h-8 w-8 place-items-center rounded-lg text-ink-2 hover:bg-ink/[0.05] disabled:opacity-30">›</button>
            <span className="tabular ml-auto text-2xl font-semibold tracking-[-0.02em] text-ink" aria-label="Month total">{summary ? rupees(summary.total) : '…'}</span>
          </div>
          {summary && summary.count === 0 ? (
            <div className="empty-state"><p className="font-medium text-ink">Nothing recorded this month.</p><p className="mt-1 text-sm text-ink-2">Tell the box on the left what you spent; a chart of your days and categories builds up here.</p></div>
          ) : summary && (
            <div className="grid gap-6 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
              <DayBars month={month} byDay={summary.byDay} />
              <CategoryBars rows={summary.byCategory} total={summary.total} />
            </div>
          )}
          <div className="mt-4 flex justify-end"><button type="button" className="inline-flex items-center gap-1.5 text-sm text-ink-2 hover:text-ink hover:underline" onClick={exportCsv}><Download aria-hidden className="h-4 w-4" />Download as CSV</button></div>
        </section>
        {expenses.length > 0 && (
          <section className={box} aria-label="Expenses">
            <SectionHead title="Entries" count={expenses.length} />
            <ul className="divide-y divide-line text-sm">
              {expenses.map((e) => (
                <li key={e.id} className="flex items-center gap-2 py-2">
                  <span className="tabular w-16 text-ink-3">{e.date.slice(5)}</span><span>{CAT[e.category]}</span><span className="min-w-0 flex-1 truncate text-ink">{e.note || e.category}</span>
                  <b className="tabular text-ink">{rupees(e.amount)}</b><button type="button" className="grid h-7 w-7 place-items-center rounded-lg text-ink-3 hover:bg-danger/10 hover:text-danger" aria-label={`Delete ${e.note || e.category} ${rupees(e.amount)}`} onClick={() => remove(e.id)}><XClose aria-hidden className="h-4 w-4" /></button>
                </li>
              ))}
            </ul>
          </section>
        )}
        {summary && summary.count === 0 && expenses.length === 0 && (
          <Examples title="How the chat answers" note="Amounts and categories are read from what you write.">
            <div className="grid gap-3 sm:grid-cols-2">
              <ExampleCard className="space-y-1.5"><p className="ml-auto w-fit rounded-2xl bg-lumen-500/15 px-3 py-1.5 text-ink">lunch 250, auto 60</p><p className="w-fit rounded-2xl bg-surface-1 px-3 py-1.5 text-ink-2">Saved ₹250 lunch (food) and ₹60 auto (travel).</p></ExampleCard>
              <ExampleCard className="space-y-1.5"><p className="ml-auto w-fit rounded-2xl bg-lumen-500/15 px-3 py-1.5 text-ink">how much on food this month?</p><p className="w-fit rounded-2xl bg-surface-1 px-3 py-1.5 text-ink-2">₹3,420 on food so far in this month, over 14 entries.</p></ExampleCard>
            </div>
          </Examples>
        )}
      </ToolLayout>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Habits

const HABIT_IDEAS = ['Read 10 pages', 'Walk 30 minutes', 'Drink 8 glasses of water', 'No phone after 11 pm', 'Practise guitar'];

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

  const controls = (
    <Panel as="form" onSubmit={add} title="Start a habit" Icon={CircleCheckBig}>
      <div className="space-y-3">
        <div className="flex gap-2">
          <label className="block w-20 shrink-0"><span className={fieldLabel}>Emoji</span><input aria-label="Habit emoji" value={form.emoji} maxLength={8} onChange={(e) => setForm({ ...form, emoji: e.target.value })} className={`${field} text-center`} /></label>
          <label className="block min-w-0 flex-1"><span className={fieldLabel}>New habit</span><input aria-label="Habit name" required maxLength={60} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Read 20 pages" className={field} /></label>
        </div>
        <label className="block"><span className={fieldLabel}>Remind me at (optional)</span><input aria-label="Reminder time" type="time" value={form.remindAt} onChange={(e) => setForm({ ...form, remindAt: e.target.value })} className={field} /></label>
        <PromptChips prompts={HABIT_IDEAS} onPick={(name) => setForm((f) => ({ ...f, name }))} />
        <Button type="submit" className="w-full">Add</Button>
      </div>
    </Panel>
  );

  return (
    <div aria-label="Habits">
      <ToolLayout controls={controls}>
        <Status msg={msg} />
        {list === null ? <p className={muted}>Loading…</p> : list.length === 0 ? (
          <>
            <StageEmpty Icon={CircleCheckBig} title="No habits yet. Start with one small thing." body="Tick it off each day. Your streak and the last eight weeks show here, and a reminder can nudge you at the time you pick." />
            <Examples title="A habit after a few weeks">
              <ExampleCard className="max-w-md">
                <div className="flex items-center gap-3">
                  <span className="grid h-11 w-11 place-items-center rounded-full border-2 border-success bg-success text-xl text-white">✓</span>
                  <div><p className="font-medium text-ink">🚶 Walk 30 minutes</p><p className={muted}>🔥 9 day streak · 31 done · reminder 07:00</p></div>
                </div>
                <div aria-hidden className="mt-3 grid grid-flow-col grid-rows-7 gap-0.5" style={{ gridTemplateColumns: 'repeat(8, minmax(0, 1fr))' }}>
                  {Array.from({ length: 56 }, (_, i) => <span key={i} className={cn('h-3 rounded-sm', (i * 7) % 11 < 6 || i > 46 ? 'bg-success' : 'bg-ink/10')} />)}
                </div>
              </ExampleCard>
            </Examples>
          </>
        ) : (
          <ul className="grid items-start gap-3 xl:grid-cols-2">
            {list.map((h) => (
              <li key={h.id} className={cn(tile, 'space-y-3', h.archived && 'opacity-60')} aria-label={h.name}>
                <div className="flex items-center gap-3">
                  <button type="button" onClick={() => toggle(h)} aria-pressed={h.doneToday} aria-label={`${h.name} done today`} disabled={h.archived}
                    className={cn('grid h-11 w-11 shrink-0 place-items-center rounded-full border-2 text-xl transition', h.doneToday ? 'border-success bg-success text-white' : 'border-line-strong hover:border-success')}>{h.doneToday ? '✓' : h.emoji}</button>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium text-ink">{h.emoji} {h.name}</p>
                    <p className={muted}>🔥 {h.streak} day streak · {h.total} done{h.remindAt ? ` · reminder ${h.remindAt}` : ''}</p>
                  </div>
                  <button type="button" className="text-xs text-ink-2 hover:underline" onClick={() => archive(h)}>{h.archived ? 'Restore' : 'Pause'}</button>
                  <button type="button" className="text-xs text-danger hover:underline" onClick={() => remove(h)} aria-label={`Delete ${h.name}`}>Delete</button>
                </div>
                <div className="grid grid-flow-col grid-rows-7 gap-0.5" style={{ gridTemplateColumns: 'repeat(8, minmax(0, 1fr))' }} aria-label={`${h.name}: last 8 weeks`}>
                  {grid.map((d) => <span key={d} title={d} className={cn('h-3 rounded-sm', h.last60.includes(d) ? 'bg-success' : 'bg-ink/10', d === today && 'ring-1 ring-lumen-500')} />)}
                </div>
              </li>
            ))}
          </ul>
        )}
      </ToolLayout>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Trips

const TRIP_IDEAS = ['Darjeeling', 'Puri', 'Sundarbans', 'Shillong', 'Varanasi'];

function TripView({ trip }) {
  const p = trip.plan;
  const budget = trip.budget / 100;
  return (
    <section className={cn(box, 'space-y-4')} aria-label={`Trip: ${trip.destination}`}>
      <div><h2 className="flex items-center gap-2 text-lg font-semibold tracking-[-0.015em] text-ink"><Plane aria-hidden className="h-5 w-5 text-lumen-600 dark:text-lumen-400" />{p.title || trip.destination}</h2><p className="mt-1 text-sm text-ink-2">{p.summary}</p></div>
      <div className="grid gap-4 xl:grid-cols-2">
        <div aria-label="Trip budget" className="rounded-xl border border-line bg-surface-1 p-4">
          <h3 className="text-sm font-semibold text-ink">Budget for {trip.people} {trip.people === 1 ? 'person' : 'people'}</h3>
          <table className="mt-2 w-full text-sm text-ink-2"><tbody>
            {Object.entries(p.budget).map(([k, v]) => <tr key={k}><td className="py-0.5 capitalize">{k}</td><td className="tabular text-right">₹{v.toLocaleString(numLocale())}</td></tr>)}
            <tr className="border-t border-line font-semibold text-ink"><td className="pt-1">Planned</td><td className="tabular pt-1 text-right">₹{p.planned.toLocaleString(numLocale())}</td></tr>
            <tr><td>Your budget</td><td className="tabular text-right">₹{budget.toLocaleString(numLocale())}</td></tr>
          </tbody></table>
          <p className={cn('mt-2 text-sm font-medium', p.overBudget ? 'text-danger' : 'text-success')}>{p.overBudget ? `₹${(-p.difference).toLocaleString(numLocale())} over your budget` : `₹${p.difference.toLocaleString(numLocale())} to spare`}</p>
          {trip.spent > 0 && <p className={muted}>Spent so far: {rupees(trip.spent)}</p>}
        </div>
        {p.weather && (
          <div aria-label="Weather" className="rounded-xl border border-line bg-surface-1 p-4"><h3 className="text-sm font-semibold text-ink">Weather ({p.weather.place})</h3>
            <ul className="mt-2 space-y-0.5 text-sm text-ink-2">{p.weather.days.map((d) => <li key={d.date} className="tabular">{d.date.slice(5)}: {Math.round(d.min)}–{Math.round(d.max)}°C{d.rainChance != null ? `, rain ${d.rainChance}%` : ''}</li>)}</ul>
            <p className={cn(muted, 'mt-2')}>From <a className="underline" href={p.weather.source.url} target="_blank" rel="noopener noreferrer">{p.weather.source.name}</a>.</p></div>
        )}
      </div>
      <ol className="grid gap-3 xl:grid-cols-2">{p.days.map((d) => (
        <li key={d.day} className="rounded-xl border border-line bg-surface-1 p-4"><h3 className="text-sm font-semibold text-ink">Day {d.day}: {d.title}</h3>
          <ul className="mt-1 list-disc pl-5 text-sm text-ink-2">{d.items.map((it, i) => <li key={i}><b className="text-ink">{it.time}</b>: {it.what}{it.cost ? <span className={muted}> · ~₹{it.cost.toLocaleString(numLocale())}</span> : null}</li>)}</ul></li>
      ))}</ol>
      {p.tips?.length > 0 && <div><h3 className="text-sm font-semibold text-ink">Tips</h3><ul className="list-disc pl-5 text-sm text-ink-2">{p.tips.map((x, i) => <li key={i}>{x}</li>)}</ul></div>}
      {p.packing?.length > 0 && <div><h3 className="text-sm font-semibold text-ink">Pack</h3><p className="text-sm text-ink-2">{p.packing.join(' · ')}</p></div>}
      <p className={muted}>Costs are estimates from the AI; check prices before you book.</p>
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
  const controls = (
    <Panel as="form" onSubmit={plan} title="Plan a trip within a budget" Icon={Plane}>
      <div className="space-y-3">
        <input aria-label="Where to" required minLength={2} maxLength={80} value={f.destination} onChange={(e) => set({ destination: e.target.value })} placeholder="Where to, e.g. Darjeeling" className={field} />
        <PromptChips label="Ideas" prompts={TRIP_IDEAS} onPick={(destination) => set({ destination })} />
        <input aria-label="From" maxLength={80} value={f.from} onChange={(e) => set({ from: e.target.value })} placeholder="From (optional), e.g. Kolkata" className={field} />
        <label className="block"><span className={fieldLabel}>Start date (optional)</span><input aria-label="Start date" type="date" min={todayIso()} value={f.startDate} onChange={(e) => set({ startDate: e.target.value })} className={field} /></label>
        <div className="grid grid-cols-2 gap-2">
          <label className="block"><span className={fieldLabel}>Days</span><input aria-label="Days" type="number" min={1} max={21} value={f.days} onChange={(e) => set({ days: e.target.value })} className={field} /></label>
          <label className="block"><span className={fieldLabel}>People</span><input aria-label="People" type="number" min={1} max={20} value={f.people} onChange={(e) => set({ people: e.target.value })} className={field} /></label>
          <label className="block"><span className={fieldLabel}>Total budget (₹)</span><input aria-label="Total budget" type="number" min={500} required value={f.budget} onChange={(e) => set({ budget: e.target.value })} className={field} /></label>
          <label className="block"><span className={fieldLabel}>Style</span><select aria-label="Style" value={f.style} onChange={(e) => set({ style: e.target.value })} className={field}><option value="budget">Budget</option><option value="comfort">Comfort</option><option value="luxury">Luxury</option></select></label>
        </div>
        <input aria-label="Interests" maxLength={200} value={f.interests} onChange={(e) => set({ interests: e.target.value })} placeholder="Interests (optional): tea gardens, food, trekking…" className={field} />
        <div className="flex items-center gap-2">
          <select aria-label="Plan language" value={f.language} onChange={(e) => set({ language: e.target.value })} className={select}>{LANGS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
          <Button type="submit" className="flex-1" disabled={busy}>{busy ? 'Planning…' : 'Plan it'}</Button>
        </div>
      </div>
    </Panel>
  );
  return (
    <div aria-label="Trips">
      <ToolLayout controls={controls}>
        <Status msg={msg} />
        {open ? <TripView trip={open} /> : <StageEmpty Icon={Plane} title="Where to next?" body="Give a place, the days and a budget. You get a day-by-day plan that fits the money, a cost breakdown, the forecast for your dates and what to pack." />}
        {list.length > 0 && (
          <section className={box} aria-label="My trips">
            <SectionHead title="My trips" count={list.length} />
            <ul className="divide-y divide-line text-sm">{list.map((t) => (
              <li key={t.id} className="flex items-center gap-2 py-2"><button type="button" className="min-w-0 flex-1 truncate text-left text-ink hover:underline" onClick={() => setOpen(t)}>{t.plan.title || t.destination}</button>
                <span className={muted}>{t.days} days · ₹{(t.budget / 100).toLocaleString(numLocale())}</span>
                <button type="button" className="text-xs text-danger hover:underline" onClick={() => remove(t.id)} aria-label={`Delete trip ${t.destination}`}>Delete</button></li>
            ))}</ul>
          </section>
        )}
        {!open && list.length === 0 && (
          <Examples title="What a plan includes" note="Your plan is written for your dates and budget.">
            <div className="grid gap-3 sm:grid-cols-3">
              <ExampleCard><p className="font-medium text-ink">Day 1: Into the hills</p><p className="mt-1 text-ink-2">Shared jeep up, momos on the Mall, sunset at the Chowrasta.</p></ExampleCard>
              <ExampleCard><p className="font-medium text-ink">Budget for 2 people</p><p className="tabular mt-1 text-ink-2">Stay ₹6,000 · Food ₹3,000 · Travel ₹5,000</p><p className="mt-1 text-success">₹3,000 to spare</p></ExampleCard>
              <ExampleCard><p className="font-medium text-ink">Pack</p><p className="mt-1 text-ink-2">Warm jacket · Rain cover · Walking shoes</p></ExampleCard>
            </div>
          </Examples>
        )}
      </ToolLayout>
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
  const controls = (
    <Panel as="form" onSubmit={go} title="Find a gift" Icon={Gift}>
      <div className="space-y-3">
        <input aria-label="For whom" required minLength={2} maxLength={80} value={f.forWhom} onChange={(e) => set({ forWhom: e.target.value })} placeholder="For whom, e.g. my grandmother" className={field} />
        <input aria-label="Occasion" required minLength={2} maxLength={80} value={f.occasion} onChange={(e) => set({ occasion: e.target.value })} placeholder="Occasion, e.g. birthday, Rakhi" className={field} />
        <PromptChips label="Occasions" prompts={['Birthday', 'Rakhi', 'Diwali', 'Anniversary', 'Housewarming']} onPick={(occasion) => set({ occasion })} />
        <div className="grid grid-cols-2 gap-2">
          <input aria-label="Their age" type="number" min={0} max={120} value={f.age} onChange={(e) => set({ age: e.target.value })} placeholder="Age (optional)" className={field} />
          <input aria-label="What they like" maxLength={200} value={f.interests} onChange={(e) => set({ interests: e.target.value })} placeholder="Likes (optional)" className={field} />
          <label className="block"><span className={fieldLabel}>From ₹</span><input aria-label="Lowest price" type="number" min={0} value={f.min} onChange={(e) => set({ min: e.target.value })} className={field} /></label>
          <label className="block"><span className={fieldLabel}>Up to ₹</span><input aria-label="Highest price" type="number" min={50} value={f.max} onChange={(e) => set({ max: e.target.value })} className={field} /></label>
        </div>
        <div className="flex items-center gap-2">
          <select aria-label="Ideas language" value={f.language} onChange={(e) => set({ language: e.target.value })} className={select}>{LANGS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
          <Button type="submit" className="flex-1" disabled={busy}>{busy ? 'Thinking…' : 'Suggest gifts'}</Button>
        </div>
      </div>
    </Panel>
  );
  return (
    <div aria-label="Gifts">
      <ToolLayout controls={controls}>
        <Status msg={msg} />
        {res ? (
          <section aria-label="Gift ideas">
            <ul className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-3">
              {res.ideas.map((i, n) => (
                <li key={n} className={tile}>
                  <p className="font-medium text-ink">{i.diy ? '✂️' : '🎁'} {i.name}</p>
                  <p className="mt-1.5 text-sm text-ink-2">{i.why}</p>
                  <p className={cn(muted, 'mt-2')}>₹{i.priceMin.toLocaleString(numLocale())}–₹{i.priceMax.toLocaleString(numLocale())}{i.where ? ` · ${i.where}` : ''}</p>
                </li>
              ))}
            </ul>
            <p className={cn(muted, 'mt-3')}>{res.note}</p>
          </section>
        ) : (
          <>
            <StageEmpty Icon={Gift} title="Stuck on what to give?" body="Say who it is for, the occasion and your price range. You get ideas that stay inside the budget, including a few you can make yourself." />
            <Examples title="What suggestions look like" note="For a grandmother's birthday, ₹500–2,000.">
              <div className="grid gap-3 sm:grid-cols-3">
                <ExampleCard><p className="font-medium text-ink">🎁 Large-print novel</p><p className="mt-1 text-ink-2">Easy on the eyes for long afternoons.</p><p className={cn(muted, 'mt-1.5')}>₹300–₹600 · bookshop</p></ExampleCard>
                <ExampleCard><p className="font-medium text-ink">🎁 Soft cotton shawl</p><p className="mt-1 text-ink-2">Warm for winter mornings.</p><p className={cn(muted, 'mt-1.5')}>₹800–₹1,500 · handloom store</p></ExampleCard>
                <ExampleCard><p className="font-medium text-ink">✂️ A family photo album</p><p className="mt-1 text-ink-2">Old and new photos, with notes from everyone.</p><p className={cn(muted, 'mt-1.5')}>₹200–₹500 · make it yourself</p></ExampleCard>
              </div>
            </Examples>
          </>
        )}
      </ToolLayout>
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

  const controls = (
    <>
      <p role="note" className="rounded-2xl border border-warning/30 bg-warning/[0.08] p-4 text-sm text-ink-2">⚕️ {note || 'Lumen only reminds you. Follow your doctor\'s prescription.'}</p>
      <Panel as="form" onSubmit={add} title="Add a medicine reminder" Icon={Pill}>
        <div className="space-y-3">
          <input aria-label="Medicine name" required maxLength={80} value={f.name} onChange={(e) => set({ name: e.target.value })} placeholder="Name, as on the prescription" className={field} />
          <input aria-label="Dose as prescribed" maxLength={80} value={f.dose} onChange={(e) => set({ dose: e.target.value })} placeholder="Dose as your doctor wrote it (optional)" className={field} />
          <div>
            <p className={fieldLabel}>Times</p>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              {f.times.map((tm, i) => (
                <span key={i} className="flex items-center gap-1">
                  <input aria-label={`Time ${i + 1}`} type="time" required value={tm} onChange={(e) => set({ times: f.times.map((x, j) => (j === i ? e.target.value : x)) })} className={select} />
                  {f.times.length > 1 && <button type="button" aria-label={`Remove time ${i + 1}`} className="text-ink-3 hover:text-danger" onClick={() => set({ times: f.times.filter((_, j) => j !== i) })}><XClose aria-hidden className="h-4 w-4" /></button>}
                </span>
              ))}
              {f.times.length < 6 && <button type="button" className="rounded-lg border border-dashed border-line-strong px-2.5 py-1.5 text-xs text-ink-2 hover:text-ink" onClick={() => set({ times: [...f.times, '20:00'] })}>＋ time</button>}
            </div>
          </div>
          <label className="block"><span className={fieldLabel}>Until (optional)</span><input aria-label="Until" type="date" min={todayIso()} value={f.endDate} onChange={(e) => set({ endDate: e.target.value })} className={field} /></label>
          <Button type="submit" className="w-full">Add reminder</Button>
        </div>
      </Panel>
    </>
  );

  return (
    <div aria-label="Medicines">
      <ToolLayout controls={controls}>
        <Status msg={msg} />
        {day && day.doses.length > 0 && (
          <section className={box} aria-label="Today's doses">
            <SectionHead title="Today" count={`${day.doses.filter((d) => d.taken).length}/${day.doses.length}`} />
            <ul className="grid gap-2 sm:grid-cols-2">{day.doses.map((d) => (
              <li key={`${d.medicineId}-${d.time}`}><label className={cn('flex items-center gap-3 rounded-xl border p-3 text-sm transition', d.taken ? 'border-success/30 bg-success/[0.06]' : 'border-line bg-surface-1 hover:border-line-strong')}>
                <input type="checkbox" className="h-4 w-4 accent-lumen-600" checked={d.taken} onChange={() => taken(d)} aria-label={`${d.name} at ${d.time} taken`} />
                <span className="tabular w-12 font-mono text-ink">{d.time}</span><span className={d.taken ? 'text-ink-3 line-through' : 'text-ink'}>{d.name}{d.dose ? ` — ${d.dose}` : ''}</span>
              </label></li>
            ))}</ul>
          </section>
        )}
        {list === null ? <p className={muted}>Loading…</p> : list.length === 0 ? (
          <StageEmpty Icon={Pill} title="No medicine reminders." body="Add a medicine with the times your doctor gave. Lumen sends a notification at each time, and today's doses show here to tick off." />
        ) : (
          <section aria-label="All medicines">
            <SectionHead title="All medicines" count={list.length} />
            <ul className="grid gap-3 xl:grid-cols-2">{list.map((m) => (
              <li key={m.id} className={cn(tile, 'flex items-center gap-3', m.paused && 'opacity-60')} aria-label={m.name}>
                <span aria-hidden className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-lumen-500/10 text-lumen-600 dark:text-lumen-400"><Pill className="h-5 w-5" /></span>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium text-ink">{m.name}{m.dose && <span className="font-normal text-ink-2"> — {m.dose}</span>}</p>
                  <p className={muted}>{m.times.join(', ')}{m.endDate ? ` · until ${m.endDate}` : ''} · {m.paused ? 'paused' : m.next ? `next ${m.next.date === todayIso() ? 'today' : m.next.date} ${m.next.time}` : 'finished'}</p>
                </div>
                <button type="button" className="text-xs text-ink-2 hover:underline" onClick={() => pause(m)}>{m.paused ? 'Resume' : 'Pause'}</button>
                <button type="button" className="text-xs text-danger hover:underline" onClick={() => remove(m)} aria-label={`Delete ${m.name}`}>Delete</button>
              </li>
            ))}</ul>
          </section>
        )}
      </ToolLayout>
    </div>
  );
}
