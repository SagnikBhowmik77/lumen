'use client';
import { clockOpts, dateLocale } from '@/lib/format';
// Phase I: Memory & time. The memory timeline, messages booked for later, "future you" letters,
// the daily digest and the private mood journal. Plus the reminder offer shown in a chat when
// someone writes "remind me on Friday…".
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { api } from '@/lib/api';
import { Button } from './ui';

const card = 'rounded-xl border border-line bg-surface-2 p-4';
const input = 'w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm dark:border-stone-700 dark:bg-stone-950';
const empty = 'rounded-xl border border-dashed border-stone-300 p-6 text-center text-sm text-stone-500 dark:border-stone-700';
const when = (d) => new Date(d).toLocaleString(dateLocale(), clockOpts({ weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }));
const dateOnly = (d) => new Date(d).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'long', year: 'numeric' });
// A Date as the value of <input type="datetime-local"> (local time).
export const toLocalInput = (d) => { const x = new Date(d); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 16); };

function useLoad(path) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => api(path).then(setData).catch((err) => setError(err.message)), [path]);
  useEffect(() => { load(); }, [load]);
  return { data, setData, error, setError, load };
}

// ---------------------------------------------------------------------------------------------

const KIND = {
  added: ['➕', 'Remembered'], edited: ['✏️', 'Changed'], replaced: ['🔁', 'Replaced'], expired: ['⌛', 'Expired'], deleted: ['🗑', 'Forgotten'],
};

export function TimelineTab() {
  const { data, error } = useLoad('/api/memories/timeline');
  if (error) return <p role="alert" className="text-sm text-red-600">{error}</p>;
  if (!data) return <p className="text-sm text-stone-500">Loading…</p>;
  if (!data.events.length) return <p className={empty}>Nothing yet. When Lumen remembers something about you, it shows up here.</p>;
  const months = [];
  for (const e of data.events) {
    const m = new Date(e.at).toLocaleDateString(dateLocale(), { month: 'long', year: 'numeric' });
    if (months.at(-1)?.month !== m) months.push({ month: m, events: [] });
    months.at(-1).events.push(e);
  }
  return (
    <div aria-label="Memory timeline">
      <p className="mb-3 text-sm text-stone-500">Everything Lumen remembered, changed or forgot about you. Forgotten memories leave no words behind. <Link href="/" className="underline">Manage memories in Settings → Memory</Link>.</p>
      {months.map((g) => (
        <section key={g.month} className="mb-4">
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-stone-500">{g.month}</h3>
          <ol className="relative space-y-2 border-l border-stone-200 pl-4 dark:border-stone-800">
            {g.events.map((e) => (
              <li key={e.id} className="text-sm">
                <span className="absolute -left-2.5 grid h-5 w-5 place-items-center rounded-full bg-white text-xs dark:bg-stone-900">{KIND[e.kind][0]}</span>
                <span className="font-medium">{KIND[e.kind][1]}</span>
                {e.kind === 'deleted' ? <span className="text-stone-500"> a memory (its words were wiped)</span>
                  : e.kind === 'replaced' || e.kind === 'edited' ? <> <s className="text-stone-400">{e.oldText}</s> → {e.text}</> : <> “{e.text}”</>}
                <span className="ml-2 text-xs text-stone-500">{when(e.at)}{e.source === 'chat' && ' · noticed in a chat'}{e.chatId && <> · <Link href={`/?chat=${e.chatId}`} className="underline">open chat</Link></>}</span>
              </li>
            ))}
          </ol>
        </section>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------

export function RemindersTab() {
  const { data, setData, error, setError } = useLoad('/api/time/reminders');
  const [text, setText] = useState('');
  const [at, setAt] = useState(() => toLocalInput(Date.now() + 3600_000));
  const [words, setWords] = useState('');
  const [busy, setBusy] = useState('');
  async function add(e) {
    e.preventDefault();
    setBusy('add'); setError('');
    try {
      const r = await api('/api/time/reminders', { method: 'POST', body: { text: text.trim(), deliverAt: new Date(at).toISOString() } });
      setData((d) => ({ reminders: [r.reminder, ...(d?.reminders ?? [])] }));
      setText('');
    } catch (err) { setError(err.message); }
    setBusy('');
  }
  async function understand() {
    setBusy('parse'); setError('');
    try {
      const r = await api('/api/time/reminders/parse', { method: 'POST', body: { text: words.trim() } });
      if (!r.when) setError('Lumen could not find a time in that. Try "tomorrow at 7 pm to call Ma".');
      else { setText(r.text); setAt(toLocalInput(r.when)); setWords(''); }
    } catch (err) { setError(err.message); }
    setBusy('');
  }
  async function cancel(r) {
    try { const x = await api(`/api/time/reminders/${r.id}`, { method: 'DELETE' }); setData((d) => ({ reminders: d.reminders.filter((y) => y.id !== x.reminder.id) })); } catch (err) { setError(err.message); }
  }
  const list = data?.reminders ?? [];
  return (
    <div>
      <div className={`${card} mb-4 space-y-2`}>
        <p className="text-sm font-medium">⏰ Message me later</p>
        <div className="flex gap-2">
          <input aria-label="Say it in your words" value={words} onChange={(e) => setWords(e.target.value)} maxLength={500} placeholder='e.g. "remind me on Friday at 6 to revise physics"' className={input} />
          <Button variant="outline" disabled={words.trim().length < 3 || busy === 'parse'} onClick={understand}>{busy === 'parse' ? '…' : 'Fill in'}</Button>
        </div>
        <form onSubmit={add} className="flex flex-wrap gap-2">
          <input aria-label="Reminder" required maxLength={500} value={text} onChange={(e) => setText(e.target.value)} placeholder="What should Lumen tell you?" className={`${input} min-w-0 flex-1`} />
          <input aria-label="When" type="datetime-local" required value={at} onChange={(e) => setAt(e.target.value)} className={`${input} w-auto`} />
          <Button type="submit" disabled={busy === 'add'}>Book it</Button>
        </form>
        <p className="text-xs text-stone-500">It arrives as a message in Lumen and a notification on your devices.</p>
      </div>
      {error && <p role="alert" className="mb-2 text-sm text-red-600">{error}</p>}
      {!data ? <p className="text-sm text-stone-500">Loading…</p> : list.length === 0 ? <p className={empty}>Nothing booked.</p> : (
        <ul aria-label="Reminders" className="space-y-2">{list.map((r) => (
          <li key={r.id} className={`${card} flex items-center gap-2 text-sm`}>
            <span>{r.status === 'sent' ? '✅' : '⏰'}</span>
            <span className="min-w-0 flex-1"><b>{r.text}</b><span className="block text-xs text-stone-500">{r.status === 'sent' ? `Sent ${when(r.sentAt)}` : when(r.deliverAt)}</span></span>
            {r.status === 'sent' && r.chatId && <Link href={`/?chat=${r.chatId}#m-${r.messageId}`} className="text-xs underline">Open</Link>}
            {r.status === 'pending' && <button type="button" onClick={() => cancel(r)} aria-label={`Cancel ${r.text}`} className="text-xs text-red-600">Cancel</button>}
          </li>
        ))}</ul>
      )}
    </div>
  );
}

// The offer in a chat after "remind me…": Lumen understood a time; the person confirms it.
export function ReminderOffer({ offer, chatId, onDone }) {
  const [text, setText] = useState(offer.text);
  const [at, setAt] = useState(toLocalInput(offer.when));
  const [error, setError] = useState('');
  async function book() {
    try {
      const r = await api('/api/time/reminders', { method: 'POST', body: { chatId, text: text.trim(), deliverAt: new Date(at).toISOString() } });
      onDone(`⏰ Booked: Lumen will message you ${when(r.reminder.deliverAt)}.`);
    } catch (err) { setError(err.message); }
  }
  return (
    <div role="region" aria-label="Reminder offer" className="mx-auto mb-2 w-full max-w-3xl rounded-xl border border-lumen-300 bg-lumen-50 px-4 py-2 text-sm dark:border-lumen-700 dark:bg-lumen-700/10">
      <p className="font-medium">⏰ Want Lumen to message you about this?</p>
      <div className="mt-1 flex flex-wrap items-center gap-2">
        <input aria-label="Reminder text" value={text} onChange={(e) => setText(e.target.value)} maxLength={500} className={`${input} min-w-0 flex-1`} />
        <input aria-label="Reminder time" type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} className={`${input} w-auto`} />
        <Button onClick={book}>Set reminder</Button>
        <Button variant="ghost" onClick={() => onDone('')}>No thanks</Button>
      </div>
      {error && <p role="alert" className="mt-1 text-red-600">{error}</p>}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------

export function LettersTab() {
  const { data, setData, error, setError, load } = useLoad('/api/time/letters');
  const [text, setText] = useState('');
  const [months, setMonths] = useState(3);
  const [open, setOpen] = useState(null);
  async function send(e) {
    e.preventDefault();
    setError('');
    try { await api('/api/time/letters', { method: 'POST', body: { text: text.trim(), months } }); setText(''); load(); } catch (err) { setError(err.message); }
  }
  async function read(l) {
    try { const r = await api(`/api/time/letters/${l.id}`); setOpen(r.letter); setData((d) => ({ letters: d.letters.map((x) => (x.id === l.id ? r.letter : x)) })); } catch (err) { setError(err.message); }
  }
  async function remove(l) {
    if (!window.confirm('Delete this letter for good?')) return;
    try { await api(`/api/time/letters/${l.id}`, { method: 'DELETE' }); setData((d) => ({ letters: d.letters.filter((x) => x.id !== l.id) })); if (open?.id === l.id) setOpen(null); } catch (err) { setError(err.message); }
  }
  return (
    <div>
      <form onSubmit={send} className={`${card} mb-4 space-y-2`}>
        <p className="text-sm font-medium">💌 Write to your future self</p>
        <p className="text-xs text-stone-500">Sealed until it arrives — you can&apos;t read it before then either. Ideas: what you hope will have changed, what you are worried about now, something to remember.</p>
        <textarea aria-label="Your letter" required maxLength={10_000} rows={5} value={text} onChange={(e) => setText(e.target.value)} placeholder="Dear future me…" className={input} />
        <div className="flex items-center gap-2">
          <label className="text-sm">Open in <select aria-label="Open in" value={months} onChange={(e) => setMonths(Number(e.target.value))} className="rounded border border-stone-300 px-1 dark:border-stone-700 dark:bg-stone-950">
            {[1, 3, 6, 12].map((m) => <option key={m} value={m}>{m} month{m > 1 ? 's' : ''}</option>)}</select></label>
          <Button type="submit" className="ml-auto">Seal and send</Button>
        </div>
      </form>
      {error && <p role="alert" className="mb-2 text-sm text-red-600">{error}</p>}
      {open && (
        <article aria-label="Letter" className={`${card} mb-4 border-lumen-300`}>
          <p className="text-xs text-stone-500">You wrote this on {dateOnly(open.writtenAt)}.</p>
          <p className="mt-2 whitespace-pre-wrap font-serif text-base leading-7">{open.text}</p>
          <button type="button" onClick={() => setOpen(null)} className="mt-2 text-xs underline">Close</button>
        </article>
      )}
      {!data ? <p className="text-sm text-stone-500">Loading…</p> : data.letters.length === 0 ? <p className={empty}>No letters yet.</p> : (
        <ul aria-label="Letters" className="space-y-2">{data.letters.map((l) => (
          <li key={l.id} className={`${card} flex items-center gap-2 text-sm`}>
            <span>{l.arrived ? '💌' : '🔒'}</span>
            <span className="min-w-0 flex-1">Written {dateOnly(l.writtenAt)} · {l.arrived ? 'arrived' : `opens ${dateOnly(l.deliverAt)}`}</span>
            {l.arrived && <Button variant="outline" className="px-2 py-1 text-xs" onClick={() => read(l)}>Read</Button>}
            <button type="button" onClick={() => remove(l)} aria-label="Delete letter" className="text-xs text-red-600">Delete</button>
          </li>
        ))}</ul>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------

export function DigestTab() {
  const { data, setData, error, setError } = useLoad('/api/time/digest');
  const [preview, setPreview] = useState(null);
  // Shown at once; put back if saving fails.
  async function save(enabled, hour) {
    setError('');
    const before = data.settings;
    setData((d) => ({ ...d, settings: { enabled, hour } }));
    try { await api('/api/time/digest', { method: 'PUT', body: { enabled, hour } }); } catch (err) { setError(err.message); setData((d) => ({ ...d, settings: before })); }
  }
  if (!data) return error ? <p role="alert" className="text-sm text-red-600">{error}</p> : <p className="text-sm text-stone-500">Loading…</p>;
  const s = data.settings;
  const shown = preview ? [{ id: 'now', day: preview.day, items: preview.items }, ...data.digests.filter((d) => d.day !== preview.day)] : data.digests;
  return (
    <div>
      <div className={`${card} mb-4 flex flex-wrap items-center gap-3 text-sm`}>
        <label className="flex items-center gap-2"><input type="checkbox" aria-label="Send me a daily digest" className="accent-lumen-500" checked={s.enabled} onChange={(e) => save(e.target.checked, s.hour)} /> Send me a daily digest at</label>
        <select aria-label="Digest hour" value={s.hour} onChange={(e) => save(s.enabled, Number(e.target.value))} className="rounded border border-stone-300 px-1 dark:border-stone-700 dark:bg-stone-950">
          {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{new Date(2000, 0, 1, h).toLocaleTimeString(dateLocale(), clockOpts({ hour: 'numeric' }))}</option>)}
        </select>
        <Button variant="outline" className="ml-auto" onClick={async () => { try { setPreview((await api('/api/time/digest/now', { method: 'POST' })).digest); } catch (err) { setError(err.message); } }}>Show today&apos;s now</Button>
        <p className="w-full text-xs text-stone-500">Made from your own chats, to-dos, reviews, focus time and reminders. No AI request, and never your journal.</p>
      </div>
      {error && <p role="alert" className="mb-2 text-sm text-red-600">{error}</p>}
      {shown.length === 0 ? <p className={empty}>No digests yet.</p> : shown.map((d) => (
        <section key={d.id} aria-label={`Digest ${d.day}`} className={`${card} mb-2`}>
          <h3 className="mb-1 text-sm font-semibold">☀️ {dateOnly(`${d.day}T12:00:00`)}</h3>
          {d.items.length === 0 ? <p className="text-sm text-stone-500">A quiet day — nothing to report.</p> : (
            <ul className="space-y-1 text-sm">{d.items.map((i, k) => <li key={k}>{i.icon} {i.url ? <Link href={i.url} className="hover:underline">{i.text}</Link> : i.text}</li>)}</ul>
          )}
        </section>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------

const MOODS = [[1, '😢', 'Very low'], [2, '😕', 'Low'], [3, '😐', 'Okay'], [4, '🙂', 'Good'], [5, '😄', 'Great']];

function Support({ support }) {
  if (!support) return null;
  return (
    <div role="note" aria-label="Support" className={`mb-4 rounded-xl border p-4 text-sm ${support.level === 'urgent' ? 'border-red-300 bg-red-50 dark:border-red-800 dark:bg-red-950/40' : 'border-sky-300 bg-sky-50 dark:border-sky-800 dark:bg-sky-950/30'}`}>
      <p className="font-medium">{support.level === 'urgent' ? 'You don’t have to go through this alone. Please talk to someone right now.' : 'It looks like things have been hard lately. That’s okay — and talking can help.'}</p>
      <ul className="mt-2 space-y-1">{support.resources.map((r) => (
        <li key={r.name}><b>{r.name}</b>: <a href={`tel:${r.phone}`} className="underline">{r.phone}</a>{r.alt && <> or <a href={`tel:${r.alt.replace(/-/g, '')}`} className="underline">{r.alt}</a></>} <span className="text-stone-500">({r.hours})</span></li>
      ))}</ul>
      {support.level === 'gentle' && <p className="mt-2 text-stone-600 dark:text-stone-400">Small things that often help: a short walk, a glass of water, slow breaths (in for 4, out for 6), or messaging someone you trust.</p>}
    </div>
  );
}

export function JournalTab() {
  const { data, error, setError, load } = useLoad('/api/time/journal');
  const [mood, setMood] = useState(null);
  const [note, setNote] = useState('');
  async function save(e) {
    e.preventDefault();
    setError('');
    try { await api('/api/time/journal', { method: 'POST', body: { mood, ...(note.trim() && { note: note.trim() }) } }); setMood(null); setNote(''); load(); } catch (err) { setError(err.message); }
  }
  async function remove(en) {
    try { await api(`/api/time/journal/${en.id}`, { method: 'DELETE' }); load(); } catch (err) { setError(err.message); }
  }
  return (
    <div>
      <p className="mb-3 text-sm text-stone-500">🔒 Private: your notes are encrypted, only you can see them, and they are never sent to the AI or used as memories.</p>
      {data && <Support support={data.support} />}
      <form onSubmit={save} className={`${card} mb-4 space-y-2`}>
        <p className="text-sm font-medium">How are you feeling today?</p>
        <div role="radiogroup" aria-label="Mood" className="flex gap-2">
          {MOODS.map(([v, emoji, label]) => (
            <button key={v} type="button" role="radio" aria-checked={mood === v} aria-label={label} onClick={() => setMood(v)}
              className={`rounded-xl px-3 py-2 text-2xl transition ${mood === v ? 'bg-lumen-100 ring-2 ring-lumen-400 dark:bg-lumen-700/30' : 'hover:bg-stone-100 dark:hover:bg-stone-800'}`}>{emoji}</button>
          ))}
        </div>
        <textarea aria-label="Journal note" maxLength={5000} rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Anything on your mind? (optional)" className={input} />
        <Button type="submit" disabled={!mood}>Save</Button>
      </form>
      {error && <p role="alert" className="mb-2 text-sm text-red-600">{error}</p>}
      {data?.month.length > 0 && (
        <div className={`${card} mb-4`} role="img" aria-label="Mood over the last 30 days">
          <p className="mb-2 text-xs font-medium text-stone-500">Last 30 days</p>
          <div className="flex h-20 items-end gap-1">{data.month.map((d) => <div key={d.day} title={`${d.day}: ${MOODS[d.mood - 1][2]}`} className="flex-1 rounded-t bg-lumen-400" style={{ height: `${d.mood * 20}%` }} />)}</div>
        </div>
      )}
      {data && (data.entries.length === 0 ? <p className={empty}>No entries yet.</p> : (
        <ul aria-label="Journal entries" className="space-y-2">{data.entries.map((en) => (
          <li key={en.id} className={`${card} flex gap-3 text-sm`}>
            <span className="text-2xl">{en.emoji}</span>
            <span className="min-w-0 flex-1"><span className="text-xs text-stone-500">{when(en.at)}</span>{en.note && <span className="mt-0.5 block whitespace-pre-wrap">{en.note}</span>}</span>
            <button type="button" onClick={() => remove(en)} aria-label="Delete entry" className="self-start text-xs text-red-600">Delete</button>
          </li>
        ))}</ul>
      ))}
    </div>
  );
}
