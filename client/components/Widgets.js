'use client';
import { dateLocale, numLocale } from '@/lib/format';
// Small tools the AI can put in a reply (a ```widget block): calculators that run in the browser,
// a shared poll, and live data cards filled by the server from real sources (never by the AI).
import { Component, useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { getSocket } from '@/lib/socket';
import { Recipe } from './ModeTools';

const card = 'not-prose my-3 rounded-xl border border-line bg-surface-2 p-4 text-sm shadow-sm dark:border-stone-700';
const input = 'w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 dark:border-stone-700 dark:bg-stone-950';
const num = (v) => (Number.isFinite(v) ? v : 0);
const fmt = (n, d = 2) => Number(n).toLocaleString(numLocale(), { maximumFractionDigits: d });

// ------------------------------------------------------------------ unit converter
const UNITS = {
  length: { m: 1, km: 1000, cm: 0.01, mm: 0.001, mile: 1609.344, yard: 0.9144, foot: 0.3048, inch: 0.0254 },
  weight: { kg: 1, g: 0.001, mg: 1e-6, tonne: 1000, pound: 0.45359237, ounce: 0.028349523125 },
  area: { 'm²': 1, 'km²': 1e6, hectare: 10_000, acre: 4046.8564224, 'ft²': 0.09290304, bigha: 1337.8 },
  volume: { litre: 1, ml: 0.001, 'm³': 1000, gallon: 3.785411784, cup: 0.2365882365 },
  speed: { 'km/h': 1, 'm/s': 3.6, mph: 1.609344, knot: 1.852 },
  temperature: { '°C': 'c', '°F': 'f', K: 'k' },
};
const toC = (v, u) => (u === 'c' ? v : u === 'f' ? (v - 32) * 5 / 9 : v - 273.15);
const fromC = (v, u) => (u === 'c' ? v : u === 'f' ? v * 9 / 5 + 32 : v + 273.15);

function UnitConverter({ spec }) {
  const [category, setCategory] = useState(UNITS[spec.category] ? spec.category : 'length');
  const units = Object.keys(UNITS[category]);
  const [from, setFrom] = useState(units[0]);
  const [to, setTo] = useState(units[1]);
  const [value, setValue] = useState(1);
  useEffect(() => { const u = Object.keys(UNITS[category]); setFrom(u[0]); setTo(u[1]); }, [category]);
  const table = UNITS[category];
  const result = category === 'temperature'
    ? fromC(toC(num(Number(value)), table[from]), table[to])
    : (num(Number(value)) * (table[from] ?? 1)) / (table[to] ?? 1);
  return (
    <div className={card} aria-label="Unit converter">
      <div className="mb-2 flex items-center justify-between"><strong>📏 Unit converter</strong>
        <select aria-label="Kind of unit" value={category} onChange={(e) => setCategory(e.target.value)} className="rounded border border-stone-300 bg-transparent px-1 text-xs dark:border-stone-700">
          {Object.keys(UNITS).map((c) => <option key={c} value={c}>{c}</option>)}
        </select></div>
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
        <div className="flex gap-1"><input aria-label="Value" type="number" value={value} onChange={(e) => setValue(e.target.value)} className={input} />
          <select aria-label="From unit" value={from} onChange={(e) => setFrom(e.target.value)} className={`${input} w-auto`}>{units.map((u) => <option key={u}>{u}</option>)}</select></div>
        <span aria-hidden>→</span>
        <div className="flex items-center gap-1"><output aria-label="Result" className="flex-1 font-semibold tabular-nums">{fmt(result, 4)}</output>
          <select aria-label="To unit" value={to} onChange={(e) => setTo(e.target.value)} className={`${input} w-auto`}>{units.map((u) => <option key={u}>{u}</option>)}</select></div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ EMI calculator
function Emi({ spec }) {
  const [p, setP] = useState(spec.principal ?? 500000);
  const [rate, setRate] = useState(spec.ratePercent ?? 8.5);
  const [years, setYears] = useState(spec.years ?? 5);
  const r = num(Number(rate)) / 12 / 100;
  const n = Math.max(1, Math.round(num(Number(years)) * 12));
  const emi = r === 0 ? num(Number(p)) / n : (num(Number(p)) * r * (1 + r) ** n) / ((1 + r) ** n - 1);
  const total = emi * n;
  return (
    <div className={card} aria-label="EMI calculator">
      <strong>🏦 Loan EMI calculator</strong>
      <div className="mt-2 grid grid-cols-3 gap-2 text-xs">
        <label>Loan (₹)<input aria-label="Loan amount" type="number" value={p} onChange={(e) => setP(e.target.value)} className={input} /></label>
        <label>Interest % a year<input aria-label="Interest rate" type="number" step="0.1" value={rate} onChange={(e) => setRate(e.target.value)} className={input} /></label>
        <label>Years<input aria-label="Years" type="number" value={years} onChange={(e) => setYears(e.target.value)} className={input} /></label>
      </div>
      <dl className="mt-3 grid grid-cols-3 gap-2">
        <div><dt className="text-xs text-stone-500">Monthly EMI</dt><dd className="text-lg font-semibold tabular-nums" aria-label="Monthly EMI">₹{fmt(emi, 0)}</dd></div>
        <div><dt className="text-xs text-stone-500">Total interest</dt><dd className="font-medium tabular-nums">₹{fmt(total - num(Number(p)), 0)}</dd></div>
        <div><dt className="text-xs text-stone-500">Total paid</dt><dd className="font-medium tabular-nums">₹{fmt(total, 0)}</dd></div>
      </dl>
    </div>
  );
}

// ------------------------------------------------------------------ timer
function beep() {
  try {
    const ctx = new AudioContext();
    [0, 0.35, 0.7].forEach((t) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = 880;
      g.gain.value = 0.15;
      o.connect(g).connect(ctx.destination);
      o.start(ctx.currentTime + t);
      o.stop(ctx.currentTime + t + 0.2);
    });
  } catch { /* no audio */ }
}
function Timer({ spec }) {
  const total = Math.max(1, Math.min(600, Number(spec.minutes) || 25)) * 60;
  const [left, setLeft] = useState(total);
  const [running, setRunning] = useState(false);
  const end = useRef(0);
  const leftRef = useRef(left);
  leftRef.current = left;
  useEffect(() => {
    if (!running) return undefined;
    end.current = Date.now() + leftRef.current * 1000;
    const id = setInterval(() => {
      const s = Math.max(0, Math.round((end.current - Date.now()) / 1000));
      setLeft(s);
      if (s === 0) { setRunning(false); beep(); }
    }, 250);
    return () => clearInterval(id);
  }, [running]);
  const mm = String(Math.floor(left / 60)).padStart(2, '0');
  const ss = String(left % 60).padStart(2, '0');
  return (
    <div className={card} aria-label="Timer">
      <div className="flex items-center justify-between"><strong>⏱️ {spec.label || 'Timer'}</strong>
        <span role="timer" aria-live="polite" className={`text-2xl font-semibold tabular-nums ${left === 0 ? 'text-emerald-600' : ''}`}>{left === 0 ? 'Done!' : `${mm}:${ss}`}</span></div>
      <div className="mt-2 flex gap-2">
        <button type="button" onClick={() => setRunning((r) => !r)} disabled={left === 0} className="rounded-lg bg-lumen-500 px-3 py-1 text-xs font-medium text-stone-950 disabled:opacity-50">{running ? 'Pause' : 'Start'}</button>
        <button type="button" onClick={() => { setRunning(false); setLeft(total); }} className="rounded-lg border border-stone-300 px-3 py-1 text-xs dark:border-stone-700">Reset</button>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ checklist (kept on this device)
function Checklist({ spec, storeKey }) {
  const items = (Array.isArray(spec.items) ? spec.items : []).slice(0, 50).map(String);
  const [done, setDone] = useState([]);
  useEffect(() => { try { setDone(JSON.parse(localStorage.getItem(storeKey) ?? '[]')); } catch { /* none */ } }, [storeKey]);
  const toggle = (i) => setDone((d) => {
    const next = d.includes(i) ? d.filter((x) => x !== i) : [...d, i];
    try { localStorage.setItem(storeKey, JSON.stringify(next)); } catch { /* private mode */ }
    return next;
  });
  return (
    <div className={card} aria-label="Checklist">
      <div className="mb-2 flex justify-between"><strong>✅ {spec.title || 'Checklist'}</strong><span className="text-xs text-stone-500">{done.length}/{items.length} done</span></div>
      <ul className="space-y-1">
        {items.map((item, i) => (
          <li key={i}><label className="flex cursor-pointer items-start gap-2">
            <input type="checkbox" checked={done.includes(i)} onChange={() => toggle(i)} className="mt-1 h-4 w-4 accent-lumen-500" />
            <span className={done.includes(i) ? 'text-stone-400 line-through' : ''}>{item}</span>
          </label></li>
        ))}
      </ul>
    </div>
  );
}

// ------------------------------------------------------------------ poll (shared, live)
function Poll({ spec, chatId, messageId, index }) {
  const [poll, setPoll] = useState(null);
  const [error, setError] = useState('');
  const url = `/api/chats/${chatId}/messages/${messageId}/polls/${index}`;
  useEffect(() => {
    if (!chatId || !messageId) return undefined;
    api(url).then((r) => setPoll(r.poll)).catch((err) => setError(err.message));
    const socket = getSocket();
    const onUpdate = (p) => { if (p.poll.messageId === messageId && p.poll.index === index) setPoll((old) => ({ ...p.poll, mine: old?.mine ?? -1 })); };
    socket.on('poll:updated', onUpdate);
    return () => socket.off('poll:updated', onUpdate);
  }, [url, chatId, messageId, index]);
  const vote = (i) => api(`${url}/vote`, { method: 'POST', body: { option: i } }).then((r) => setPoll(r.poll)).catch((err) => setError(err.message));
  const options = poll?.options ?? (spec.options ?? []).map((text) => ({ text, votes: 0 }));
  const total = poll?.total ?? 0;
  return (
    <div className={card} aria-label="Poll">
      <strong>📊 {spec.question || 'Poll'}</strong>
      <ul className="mt-2 space-y-1.5">
        {options.map((o, i) => (
          <li key={i}>
            <button type="button" onClick={() => vote(i)} aria-pressed={poll?.mine === i} disabled={!poll}
              className={`relative w-full overflow-hidden rounded-lg border px-3 py-1.5 text-left ${poll?.mine === i ? 'border-lumen-500' : 'border-stone-300 dark:border-stone-700'}`}>
              <span aria-hidden className="absolute inset-y-0 left-0 bg-lumen-100 dark:bg-lumen-700/30" style={{ width: `${total ? (o.votes / total) * 100 : 0}%` }} />
              <span className="relative flex justify-between"><span>{poll?.mine === i && '✓ '}{o.text}</span><span className="tabular-nums text-stone-500">{o.votes}</span></span>
            </button>
          </li>
        ))}
      </ul>
      <p className="mt-1 text-xs text-stone-500">{total} vote{total === 1 ? '' : 's'} · press again to take your vote back</p>
      {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
    </div>
  );
}

// ------------------------------------------------------------------ live data cards
function useLive(path) {
  const [state, setState] = useState({ data: null, error: null });
  useEffect(() => {
    let live = true;
    api(path).then((data) => live && setState({ data, error: null })).catch((err) => live && setState({ data: null, error: err }));
    return () => { live = false; };
  }, [path]);
  return state;
}
const Source = ({ s }) => (s ? <p className="mt-2 text-[11px] text-stone-500">Live data from <a href={s.url} target="_blank" rel="noopener noreferrer" className="underline">{s.name}</a></p> : null);
const Failed = ({ error }) => <p className="text-stone-500">{error.code === 'not_configured' ? `${error.message}.` : `Couldn't load live data: ${error.message}`}</p>;

function Weather({ spec }) {
  const { data, error } = useLive(`/api/tools/weather?city=${encodeURIComponent(spec.city ?? '')}`);
  return (
    <div className={card} aria-label="Weather">
      {error ? <Failed error={error} /> : !data ? <p className="animate-pulse text-stone-500">Getting the weather for {spec.city}…</p> : (
        <>
          <div className="flex items-baseline justify-between"><strong>{data.place}</strong><span className="text-xs text-stone-500">{data.time ? String(data.time).replace('T', ' ') : ''}</span></div>
          <div className="mt-1 flex items-center gap-4">
            <span className="text-3xl font-semibold tabular-nums">{Math.round(data.current.temperature)}°C</span>
            <span>{data.current.summary}<br /><span className="text-xs text-stone-500">Feels {Math.round(data.current.feelsLike)}° · humidity {data.current.humidity}% · wind {fmt(data.current.wind, 0)} km/h</span></span>
          </div>
          <ul className="mt-3 grid grid-cols-3 gap-2 text-center text-xs">
            {data.days.map((d) => (
              <li key={d.day} className="rounded-lg bg-stone-50 p-2 dark:bg-stone-800/50">
                <div className="font-medium">{new Date(`${d.day}T00:00:00`).toLocaleDateString(dateLocale(), { weekday: 'short' })}</div>
                <div>{d.summary.split(' ')[0]}</div><div className="tabular-nums">{Math.round(d.max)}° / {Math.round(d.min)}°</div>
                {d.rainChance != null && <div className="text-stone-500">☔ {d.rainChance}%</div>}
              </li>
            ))}
          </ul>
          <Source s={data.source} />
        </>
      )}
    </div>
  );
}

function Currency({ spec }) {
  const from = String(spec.from ?? 'USD').toUpperCase();
  const to = String(spec.to ?? 'INR').toUpperCase();
  const { data, error } = useLive(`/api/tools/currency?from=${from}&to=${to}`);
  const [amount, setAmount] = useState(Number(spec.amount) || 1);
  return (
    <div className={card} aria-label="Currency">
      {error ? <Failed error={error} /> : !data ? <p className="animate-pulse text-stone-500">Getting today&apos;s rate…</p> : (
        <>
          <strong>💱 {from} → {to}</strong>
          <div className="mt-2 flex items-center gap-2">
            <input aria-label={`Amount in ${from}`} type="number" value={amount} onChange={(e) => setAmount(e.target.value)} className={`${input} w-32`} />
            <span>{from} =</span><output className="text-xl font-semibold tabular-nums">{fmt(num(Number(amount)) * data.rate)}</output><span>{to}</span>
          </div>
          <p className="mt-1 text-xs text-stone-500">1 {from} = {data.rate} {to} · rate of {data.date}</p>
          <Source s={data.source} />
        </>
      )}
    </div>
  );
}

function Cricket() {
  const { data, error } = useLive('/api/tools/cricket');
  return (
    <div className={card} aria-label="Cricket scores">
      <strong>🏏 Live cricket</strong>
      {error ? <Failed error={error} /> : !data ? <p className="animate-pulse text-stone-500">Getting scores…</p> : (
        <>
          <ul className="mt-2 space-y-2">
            {data.matches.length === 0 && <li className="text-stone-500">No matches right now.</li>}
            {data.matches.map((m) => (
              <li key={m.name} className="rounded-lg bg-stone-50 p-2 dark:bg-stone-800/50">
                <div className="font-medium">{m.name}</div>
                {m.score.map((s) => <div key={s.inning} className="text-xs tabular-nums">{s.inning}: {s.runs}/{s.wickets} ({s.overs} ov)</div>)}
                <div className="text-xs text-stone-500">{m.status}</div>
              </li>
            ))}
          </ul>
          <Source s={data.source} />
        </>
      )}
    </div>
  );
}

// One broken card (unexpected data from a live service, say) shows a note in its place instead of
// taking the whole page down with it.
class CardBoundary extends Component {
  constructor(props) { super(props); this.state = { failed: false }; }
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(err) { console.error('Card failed to show:', err); }
  render() {
    if (this.state.failed) return <div className={card}><p className="text-stone-500">This card couldn&apos;t be shown. The rest of the reply is fine.</p></div>;
    return this.props.children;
  }
}

export default function Widget(props) {
  return <CardBoundary key={JSON.stringify(props.spec ?? null)}><WidgetBody {...props} /></CardBoundary>;
}

function WidgetBody({ spec, chatId, messageId, index }) {
  if (!spec || typeof spec !== 'object') return null;
  switch (spec.type) {
    case 'unit-converter': return <UnitConverter spec={spec} />;
    case 'emi': return <Emi spec={spec} />;
    case 'timer': return <Timer spec={spec} />;
    case 'checklist': return <Checklist spec={spec} storeKey={`lumen.check.${messageId}.${index}`} />;
    case 'poll': return <Poll spec={spec} chatId={chatId} messageId={messageId} index={index} />;
    case 'weather': return <Weather spec={spec} />;
    case 'currency': return <Currency spec={spec} />;
    case 'cricket': return <Cricket />;
    case 'recipe': return <Recipe spec={spec} />;
    default: return null;
  }
}
