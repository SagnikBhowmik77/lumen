'use client';
import { clockOpts, dateLocale } from '@/lib/format';
// Phase I: Memory & time. The memory timeline, messages booked for later, "future you" letters,
// the daily digest and the private mood journal. Plus the reminder offer shown in a chat when
// someone writes "remind me on Friday…".
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { api } from '@/lib/api';
import { AlarmClock, History, Mail, Newspaper, NotebookText } from 'lucide-react';
import { Button } from './ui';
import { ExampleCard, Examples, Panel, PromptChips, SectionHead, StageEmpty, ToolLayout, field, fieldLabel, muted, tile } from './ToolKit';

// Examples (always under an "Examples" label; never saved or mixed with the person's own).
const REMINDER_IDEAS = ['tomorrow at 7 pm to call Ma', 'on Friday at 6 to revise physics', 'in 2 hours to drink water'];
const SAMPLE_TIMELINE = [['➕', 'Remembered', '“My board exam is on 15 March”'], ['🔁', 'Replaced', '“I live in Kolkata” → “I live in Delhi now”'], ['⌛', 'Expired', '“I have a viva next week”']];
const SAMPLE_DIGEST = ['💬 3 chats: Newton’s laws, a cover letter, dinner ideas', '🃏 12 cards due today in “Water cycle cards”', '🎯 50 minutes of focus · 🔥 4-day streak', '⏰ Tomorrow 7 pm: call Ma'];
const LETTER_IDEAS = ['What I hope will have changed by then:', 'What I am worried about right now:', 'Something I never want to forget:'];

const input = 'w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm dark:border-stone-700 dark:bg-stone-950';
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
  if (!data.events.length) {
    return (
      <div className="space-y-6">
        <StageEmpty Icon={History} title="Nothing remembered yet" body="When Lumen remembers something about you, it shows up here, and so does every change. Try telling it in a chat: “Remember that my board exam is on 15 March”." />
        <Examples title="What the timeline looks like">
          <ExampleCard>
            <ol className="relative space-y-2 border-l border-line pl-4">
              {SAMPLE_TIMELINE.map(([icon, kind, text]) => (
                <li key={text}><span className="absolute -left-2.5 grid h-5 w-5 place-items-center rounded-full bg-surface-2 text-xs">{icon}</span><b className="text-ink">{kind}</b> <span className="text-ink-2">{text}</span></li>
              ))}
            </ol>
          </ExampleCard>
        </Examples>
      </div>
    );
  }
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
  const controls = (
    <Panel title="Message me later" Icon={AlarmClock}>
      <div className="space-y-4">
        <div>
          <label className={fieldLabel} htmlFor="rem-words">Say it in your words</label>
          <div className="flex gap-2">
            <input id="rem-words" aria-label="Say it in your words" value={words} onChange={(e) => setWords(e.target.value)} maxLength={500} placeholder='"on Friday at 6 to revise physics"' className={field} />
            <Button variant="outline" disabled={words.trim().length < 3 || busy === 'parse'} onClick={understand}>{busy === 'parse' ? '…' : 'Fill in'}</Button>
          </div>
        </div>
        <PromptChips prompts={REMINDER_IDEAS} onPick={setWords} />
        <form onSubmit={add} className="space-y-3 border-t border-line pt-4">
          <div>
            <label className={fieldLabel} htmlFor="rem-text">Reminder</label>
            <input id="rem-text" aria-label="Reminder" required maxLength={500} value={text} onChange={(e) => setText(e.target.value)} placeholder="What should Lumen tell you?" className={field} />
          </div>
          <div>
            <label className={fieldLabel} htmlFor="rem-when">When</label>
            <input id="rem-when" aria-label="When" type="datetime-local" required value={at} onChange={(e) => setAt(e.target.value)} className={field} />
          </div>
          <Button type="submit" size="lg" className="w-full" disabled={busy === 'add'}>Book it</Button>
        </form>
        <p className={muted}>It arrives as a message in Lumen and a notification on your devices.</p>
      </div>
    </Panel>
  );
  return (
    <ToolLayout controls={controls}>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      {!data ? <p className={muted}>Loading…</p> : list.length === 0 ? (
        <StageEmpty Icon={AlarmClock} title="Nothing booked." body="Write it the way you would say it, press Fill in, check the time and book it. Lumen messages you right on time." />
      ) : (
        <section aria-label="Booked">
          <SectionHead title="Booked" count={list.length} />
          <ul aria-label="Reminders" className="space-y-2">{list.map((r) => (
            <li key={r.id} className={`${tile} flex items-center gap-3 text-sm`}>
              <span className="text-lg">{r.status === 'sent' ? '✅' : '⏰'}</span>
              <span className="min-w-0 flex-1"><b className="text-ink">{r.text}</b><span className="block text-xs text-ink-3">{r.status === 'sent' ? `Sent ${when(r.sentAt)}` : when(r.deliverAt)}</span></span>
              {r.status === 'sent' && r.chatId && <Link href={`/?chat=${r.chatId}#m-${r.messageId}`} className="text-xs text-lumen-700 underline dark:text-lumen-300">Open</Link>}
              {r.status === 'pending' && <button type="button" onClick={() => cancel(r)} aria-label={`Cancel ${r.text}`} className="text-xs text-danger hover:underline">Cancel</button>}
            </li>
          ))}</ul>
        </section>
      )}
      {data && (
        <Examples title="What arrives" note="A reminder shows up as a message from Lumen.">
          <ExampleCard className="flex items-start gap-3">
            <span className="text-lg">⏰</span>
            <span><b className="text-ink">Revise physics: chapter 4, Newton&apos;s laws</b><span className="block text-xs text-ink-3">Fri, 6:00 pm · also as a notification on your phone</span></span>
          </ExampleCard>
        </Examples>
      )}
    </ToolLayout>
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
  const controls = (
    <Panel as="form" onSubmit={send} title="Write to your future self" Icon={Mail}>
      <div className="space-y-4">
        <textarea aria-label="Your letter" required maxLength={10_000} rows={9} value={text} onChange={(e) => setText(e.target.value)} placeholder="Dear future me…" className={`${field} font-serif leading-7`} />
        <PromptChips label="Not sure what to write?" prompts={LETTER_IDEAS} onPick={(p) => setText((t) => (t.trim() ? `${t.trimEnd()}\n\n${p}` : `Dear future me,\n\n${p}`))} />
        <div>
          <label className={fieldLabel} htmlFor="letter-months">Open in</label>
          <select id="letter-months" aria-label="Open in" value={months} onChange={(e) => setMonths(Number(e.target.value))} className={field}>
            {[1, 3, 6, 12].map((m) => <option key={m} value={m}>{m} month{m > 1 ? 's' : ''}</option>)}
          </select>
        </div>
        <Button type="submit" size="lg" className="w-full">Seal and send</Button>
        <p className={muted}>Sealed until it arrives — you can&apos;t read it before then either.</p>
      </div>
    </Panel>
  );
  return (
    <ToolLayout controls={controls}>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      {open && (
        <article aria-label="Letter" className="rounded-2xl border border-lumen-500/30 bg-surface-2 p-6 shadow-sm">
          <p className="text-xs text-ink-3">You wrote this on {dateOnly(open.writtenAt)}.</p>
          <p className="mt-3 whitespace-pre-wrap font-serif text-lg leading-8 text-ink">{open.text}</p>
          <button type="button" onClick={() => setOpen(null)} className="mt-4 text-xs text-ink-2 underline">Close</button>
        </article>
      )}
      {!data ? <p className={muted}>Loading…</p> : data.letters.length === 0 ? (
        <StageEmpty Icon={Mail} title="No letters yet." body="Write to yourself in 1, 3, 6 or 12 months. It stays sealed, even from you, and arrives as a message on the day." />
      ) : (
        <section aria-label="Sealed and arrived">
          <SectionHead title="Your letters" count={data.letters.length} />
          <ul aria-label="Letters" className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(240px,1fr))]">{data.letters.map((l) => (
            <li key={l.id} className={`${tile} flex flex-col gap-3 text-sm`}>
              <span className="text-3xl">{l.arrived ? '💌' : '🔒'}</span>
              <span className="min-w-0 flex-1 text-ink-2">Written {dateOnly(l.writtenAt)}<br /><b className="text-ink">{l.arrived ? 'Arrived' : `Sealed · opens ${dateOnly(l.deliverAt)}`}</b></span>
              <span className="flex items-center gap-3">
                {l.arrived && <Button variant="outline" size="sm" onClick={() => read(l)}>Read</Button>}
                <button type="button" onClick={() => remove(l)} aria-label="Delete letter" className="ml-auto text-xs text-danger hover:underline">Delete</button>
              </span>
            </li>
          ))}</ul>
        </section>
      )}
    </ToolLayout>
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
  const controls = (
    <Panel title="Daily digest" Icon={Newspaper}>
      <div className="space-y-4 text-sm">
        <label className="flex items-center gap-2.5 text-ink"><input type="checkbox" aria-label="Send me a daily digest" className="h-4 w-4 accent-lumen-500" checked={s.enabled} onChange={(e) => save(e.target.checked, s.hour)} /> Send me a daily digest</label>
        <div>
          <label className={fieldLabel} htmlFor="digest-hour">At</label>
          <select id="digest-hour" aria-label="Digest hour" value={s.hour} onChange={(e) => save(s.enabled, Number(e.target.value))} className={field}>
            {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{new Date(2000, 0, 1, h).toLocaleTimeString(dateLocale(), clockOpts({ hour: 'numeric' }))}</option>)}
          </select>
        </div>
        <Button variant="outline" size="lg" className="w-full" onClick={async () => { try { setPreview((await api('/api/time/digest/now', { method: 'POST' })).digest); } catch (err) { setError(err.message); } }}>Show today&apos;s now</Button>
        <p className={muted}>Made from your own chats, to-dos, reviews, focus time and reminders. No AI request, and never your journal.</p>
      </div>
    </Panel>
  );
  return (
    <ToolLayout controls={controls}>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      {shown.length === 0 ? (
        <StageEmpty Icon={Newspaper} title="No digests yet." body="Switch it on, or press “Show today's now”: one short page of what you did, what is due and what is coming up." />
      ) : (
        <div className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(300px,1fr))]">
          {shown.map((d) => (
            <section key={d.id} aria-label={`Digest ${d.day}`} className={tile}>
              <h3 className="mb-2 text-sm font-semibold text-ink">☀️ {dateOnly(`${d.day}T12:00:00`)}</h3>
              {d.items.length === 0 ? <p className="text-sm text-ink-3">A quiet day — nothing to report.</p> : (
                <ul className="space-y-1.5 text-sm text-ink-2">{d.items.map((i, k) => <li key={k}>{i.icon} {i.url ? <Link href={i.url} className="hover:underline">{i.text}</Link> : i.text}</li>)}</ul>
              )}
            </section>
          ))}
        </div>
      )}
      {!preview && data.digests.length === 0 && (
        <Examples title="A sample digest">
          <ExampleCard>
            <p className="mb-2 font-semibold text-ink">Tuesday, 3 December</p>
            <ul className="space-y-1.5 text-ink-2">{SAMPLE_DIGEST.map((x) => <li key={x}>{x}</li>)}</ul>
          </ExampleCard>
        </Examples>
      )}
    </ToolLayout>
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
  const controls = (
    <Panel as="form" onSubmit={save} title="How are you feeling today?" Icon={NotebookText}>
      <div className="space-y-4">
        <div role="radiogroup" aria-label="Mood" className="grid grid-cols-5 gap-1.5">
          {MOODS.map(([v, emoji, label]) => (
            <button key={v} type="button" role="radio" aria-checked={mood === v} aria-label={label} onClick={() => setMood(v)}
              className={`flex flex-col items-center gap-1 rounded-xl border py-2.5 text-3xl transition ${mood === v ? 'border-lumen-500/60 bg-lumen-500/15' : 'border-line bg-surface-1 hover:border-line-strong'}`}>
              {emoji}<span aria-hidden className="text-2xs text-ink-3">{label}</span>
            </button>
          ))}
        </div>
        <textarea aria-label="Journal note" maxLength={5000} rows={5} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Anything on your mind? (optional)" className={field} />
        <Button type="submit" size="lg" className="w-full" disabled={!mood}>Save</Button>
        <p className={muted}>🔒 Private: your notes are encrypted, only you can see them, and they are never sent to the AI or used as memories.</p>
      </div>
    </Panel>
  );
  return (
    <ToolLayout controls={controls}>
      {data && <Support support={data.support} />}
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      {data?.month.length > 0 && (
        <section className="rounded-2xl border border-line bg-surface-2 p-5 shadow-xs" role="img" aria-label="Mood over the last 30 days">
          <p className="mb-3 text-sm font-semibold text-ink">Last 30 days</p>
          <div className="flex h-40 items-end gap-1">{data.month.map((d) => <div key={d.day} title={`${d.day}: ${MOODS[d.mood - 1][2]}`} className="flex-1 rounded-t bg-lumen-500/80" style={{ height: `${d.mood * 20}%` }} />)}</div>
        </section>
      )}
      {data && (data.entries.length === 0 ? (
        <StageEmpty Icon={NotebookText} title="No entries yet." body="Pick a face for today, and add a line if you like. After a few days you see your month as a chart." />
      ) : (
        <ul aria-label="Journal entries" className="space-y-2">{data.entries.map((en) => (
          <li key={en.id} className={`${tile} flex gap-3 text-sm`}>
            <span className="text-2xl">{en.emoji}</span>
            <span className="min-w-0 flex-1"><span className="text-xs text-ink-3">{when(en.at)}</span>{en.note && <span className="mt-0.5 block whitespace-pre-wrap text-ink-2">{en.note}</span>}</span>
            <button type="button" onClick={() => remove(en)} aria-label="Delete entry" className="self-start text-xs text-danger hover:underline">Delete</button>
          </li>
        ))}</ul>
      ))}
    </ToolLayout>
  );
}
