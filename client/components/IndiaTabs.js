'use client';
import { dateLocale } from '@/lib/format';
// Phase T: built for India — scheme finder, form helper, official letters, festival & exam
// calendar, farmer mode.
import { useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { uploadImage } from '@/lib/images';
import { Markdown } from '@/lib/markdown';
import { Button } from '@/components/ui';

const card = 'rounded-xl border border-line bg-surface-2 p-4';
const input = 'w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm dark:border-stone-700 dark:bg-stone-950';
const select = input.replace('w-full ', '');
const empty = 'rounded-xl border border-dashed border-stone-300 p-6 text-center text-sm text-stone-500 dark:border-stone-700';
const small = 'text-xs text-stone-500';
const linkBtn = 'text-sm text-lumen-700 underline disabled:opacity-50 dark:text-lumen-300';
const LANGS = [['en', 'English'], ['bn', 'বাংলা'], ['hi', 'हिन्दी']];
const remember = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode */ } };
const recall = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
const todayIso = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
const daysUntil = (date) => Math.round((new Date(`${date}T00:00:00+05:30`) - new Date(`${todayIso()}T00:00:00+05:30`)) / 86_400_000);
const longDate = (date) => new Date(`${date}T12:00:00+05:30`).toLocaleDateString(dateLocale(), { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

function LanguagePick({ value, onChange, label = 'Language' }) {
  return <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className={select}>{LANGS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>;
}

// Takes or picks a photo, shrinks and uploads it; returns the upload.
function PhotoPick({ label, onUploaded, busy }) {
  const pick = useRef(null);
  const [preview, setPreview] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  async function chosen(file) {
    setError(''); setSending(true);
    setPreview(URL.createObjectURL(file));
    try { onUploaded(await uploadImage(file)); } catch (err) { setError(err.message); } finally { setSending(false); }
  }
  return (
    <div className="flex flex-wrap items-center gap-3">
      <input ref={pick} type="file" accept="image/*" capture="environment" className="hidden" aria-label={label}
        onChange={(e) => { const f = e.target.files?.[0]; if (f) chosen(f); e.target.value = ''; }} />
      <Button onClick={() => pick.current?.click()} disabled={busy || sending}>{sending ? 'Uploading…' : busy ? 'Reading…' : `📷 ${label}`}</Button>
      {preview && <img src={preview} alt="Your photo" className="h-16 w-16 rounded-lg border border-stone-300 object-cover dark:border-stone-700" />}
      {error && <span role="alert" className="text-sm text-red-600">{error}</span>}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Scheme finder

const OCCUPATIONS = [['farmer', 'Farmer'], ['student', 'Student'], ['business', 'Business / self-employed'], ['vendor', 'Street vendor'], ['artisan', 'Artisan / craftsperson'],
  ['worker', 'Daily-wage / unorganised worker'], ['salaried', 'Salaried job'], ['unemployed', 'Looking for work'], ['homemaker', 'Homemaker'], ['retired', 'Retired']];
const INCOMES = [['lt1', 'Under ₹1 lakh'], ['1to3', '₹1–3 lakh'], ['3to6', '₹3–6 lakh'], ['6to9', '₹6–9 lakh'], ['gt9', 'Over ₹9 lakh']];
const YES_NO = [['ownsHouse', 'We have our own pucca house'], ['bankAccount', 'I have a bank account'], ['taxPayer', 'I pay income tax'], ['disability', 'I have a disability'],
  ['widow', 'I am a widow'], ['daughterUnder10', 'I have a daughter under 10'], ['pregnant', 'I am pregnant or a new mother']];
const START = { state: 'West Bengal', area: 'rural', age: 30, gender: 'female', occupation: 'farmer', income: '1to3', category: 'general', ownsHouse: false, bankAccount: true, taxPayer: false, disability: false, widow: false, daughterUnder10: false, pregnant: false };

export function SchemesTab() {
  const [states, setStates] = useState([]);
  const [a, setA] = useState(START);
  const [result, setResult] = useState(null);
  const [explained, setExplained] = useState(null);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  useEffect(() => {
    setA((cur) => ({ ...cur, ...recall('lumen.schemeAnswers', {}) }));
    api('/api/india/schemes/options').then((r) => setStates(r.states)).catch((e) => setMsg(e.message));
  }, []);
  const set = (patch) => setA((cur) => ({ ...cur, ...patch }));

  async function find(e) {
    e.preventDefault();
    setBusy('find'); setMsg(''); setExplained(null);
    remember('lumen.schemeAnswers', a);
    try { setResult(await api('/api/india/schemes/find', { method: 'POST', body: { answers: { ...a, age: Number(a.age) } } })); } catch (err) { setMsg(err.message); } finally { setBusy(''); }
  }
  async function explain(language) {
    setBusy(language); setMsg('');
    try { setExplained((await api('/api/india/schemes/explain', { method: 'POST', body: { ids: result.schemes.slice(0, 12).map((s) => s.id), language, answers: { ...a, age: Number(a.age) } } })).text); } catch (err) { setMsg(err.message); } finally { setBusy(''); }
  }

  return (
    <div aria-label="Scheme finder" className="space-y-3">
      <form onSubmit={find} className={`${card} space-y-3`}>
        <h2 className="font-semibold">🏛 Find government schemes for you</h2>
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="text-sm">State<select aria-label="State" value={a.state} onChange={(e) => set({ state: e.target.value })} className={input}>{states.map((s) => <option key={s}>{s}</option>)}</select></label>
          <label className="text-sm">Where you live<select aria-label="Area" value={a.area} onChange={(e) => set({ area: e.target.value })} className={input}><option value="rural">Village / rural</option><option value="urban">Town / city</option></select></label>
          <label className="text-sm">Age<input aria-label="Age" type="number" min={0} max={120} required value={a.age} onChange={(e) => set({ age: e.target.value })} className={input} /></label>
          <label className="text-sm">Gender<select aria-label="Gender" value={a.gender} onChange={(e) => set({ gender: e.target.value })} className={input}><option value="female">Female</option><option value="male">Male</option><option value="other">Other</option></select></label>
          <label className="text-sm">Work<select aria-label="Work" value={a.occupation} onChange={(e) => set({ occupation: e.target.value })} className={input}>{OCCUPATIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
          <label className="text-sm">Family income a year<select aria-label="Family income" value={a.income} onChange={(e) => set({ income: e.target.value })} className={input}>{INCOMES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
          <label className="text-sm">Category<select aria-label="Category" value={a.category} onChange={(e) => set({ category: e.target.value })} className={input}><option value="general">General</option><option value="obc">OBC</option><option value="sc">SC</option><option value="st">ST</option></select></label>
        </div>
        <div className="grid gap-1 sm:grid-cols-2">
          {YES_NO.map(([k, l]) => <label key={k} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={Boolean(a[k])} onChange={(e) => set({ [k]: e.target.checked })} />{l}</label>)}
        </div>
        <div className="flex items-center gap-3">
          <Button type="submit" disabled={busy === 'find'}>{busy === 'find' ? 'Finding…' : 'Find schemes'}</Button>
          <span className={small}>Your answers stay on this device; nothing is saved on the server.</span>
        </div>
      </form>
      {msg && <p role="status" className="text-sm">{msg}</p>}
      {result && (
        <section aria-label="Schemes for you" className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="mr-auto font-semibold">{result.schemes.length} scheme(s) may fit you</h2>
            {result.schemes.length > 0 && <>
              <Button variant="outline" disabled={Boolean(busy)} onClick={() => explain('bn')}>{busy === 'bn' ? '…' : 'বাংলায় বুঝিয়ে বলো'}</Button>
              <Button variant="outline" disabled={Boolean(busy)} onClick={() => explain('hi')}>{busy === 'hi' ? '…' : 'हिन्दी में समझाओ'}</Button>
            </>}
          </div>
          <p className={small}>A first check from your answers, not a promise: rules and amounts change, so always confirm on the official site before applying. Never pay an agent to apply for a free scheme.</p>
          {explained && <div className={`${card} text-sm`} aria-label="Explained"><Markdown text={explained} /></div>}
          <ul className="space-y-2">
            {result.schemes.map((s) => (
              <li key={s.id} className={card} aria-label={s.name}>
                <div className="flex flex-wrap items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{s.name} <span className="ml-1 rounded bg-stone-100 px-1.5 text-xs font-normal dark:bg-stone-800">{s.level === 'state' ? s.state : 'Central'}</span></p>
                    <p className={small}>{s.ministry}</p>
                    <p className="mt-1 text-sm">{s.benefit}</p>
                    <p className="mt-1 text-sm text-green-700 dark:text-green-400">✓ {s.why}</p>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    <a href={s.link} target="_blank" rel="noopener noreferrer" className={linkBtn}>Official site ↗</a>
                    {s.also && <a href={s.also} target="_blank" rel="noopener noreferrer" className="text-xs underline">Check your name ↗</a>}
                  </div>
                </div>
              </li>
            ))}
          </ul>
          {result.hidden > 0 && <p className={small}>{result.hidden} more scheme(s) matched but are hidden because their official site is not answering right now.</p>}
          <div className={card}><p className="text-sm"><a href={result.more.link} target="_blank" rel="noopener noreferrer" className={linkBtn}>{result.more.name} ↗</a> — {result.more.benefit}</p></div>
        </section>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Form helper

function FormGuide({ g }) {
  const r = g.result;
  return (
    <section className={`${card} space-y-2`} aria-label={`Form: ${g.title}`}>
      <h2 className="font-semibold">📄 {r.title}</h2>
      {r.purpose && <p className="text-sm">{r.purpose}</p>}
      <ol className="space-y-2">
        {r.fields.map((f, i) => (
          <li key={i} className="rounded-lg border border-stone-200 p-2 text-sm dark:border-stone-800">
            <p className="font-medium">{i + 1}. {f.label} {f.required && <span className="ml-1 rounded bg-red-100 px-1 text-xs text-red-700 dark:bg-red-900/40 dark:text-red-300">required</span>}</p>
            {f.meaning && <p>{f.meaning}</p>}
            {f.howToFill && <p className="text-stone-600 dark:text-stone-400">✍️ {f.howToFill}</p>}
            {f.example && <p className={small}>e.g. {f.example}</p>}
          </li>
        ))}
      </ol>
      {r.documents?.length > 0 && <div><h3 className="text-sm font-semibold">Documents to attach</h3><ul className="list-disc pl-5 text-sm">{r.documents.map((d, i) => <li key={i}>{d}</li>)}</ul></div>}
      {r.tips?.length > 0 && <div><h3 className="text-sm font-semibold">Tips</h3><ul className="list-disc pl-5 text-sm">{r.tips.map((d, i) => <li key={i}>{d}</li>)}</ul></div>}
      {r.submitTo && <p className="text-sm"><b>Submit to:</b> {r.submitTo}</p>}
    </section>
  );
}

export function FormsTab() {
  const [language, setLanguage] = useState('bn');
  const [guide, setGuide] = useState(null);
  const [list, setList] = useState([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  useEffect(() => { api('/api/india/forms').then((r) => setList(r.guides)).catch(() => {}); }, []);
  async function read(up) {
    setBusy(true); setMsg('');
    try { const r = await api('/api/india/forms', { method: 'POST', body: { uploadId: up.id, language } }); setGuide(r.guide); setList((l) => [r.guide, ...l]); } catch (err) { setMsg(err.message); } finally { setBusy(false); }
  }
  async function remove(id) {
    if (!window.confirm('Delete this form guide and its photo?')) return;
    try { await api(`/api/india/guides/${id}`, { method: 'DELETE' }); setList((l) => l.filter((x) => x.id !== id)); if (guide?.id === id) setGuide(null); } catch (err) { setMsg(err.message); }
  }
  return (
    <div aria-label="Form helper" className="space-y-3">
      <div className={`${card} space-y-2`}>
        <h2 className="font-semibold">📄 Understand a government form</h2>
        <p className="text-sm">Take a clear photo of the whole form page. Lumen explains every field and what to write.</p>
        <div className="flex flex-wrap items-center gap-2"><span className="text-sm">Explain in</span><LanguagePick value={language} onChange={setLanguage} label="Explanation language" /></div>
        <PhotoPick label="Photo of the form" busy={busy} onUploaded={read} />
        <p className={small}>🔒 Lumen explains the fields; it never fills in or repeats your Aadhaar, PAN, bank or phone numbers. Fill those in yourself.</p>
      </div>
      {msg && <p role="status" className="text-sm">{msg}</p>}
      {guide && <FormGuide g={guide} />}
      {list.length > 0 && (
        <section className={card} aria-label="Earlier forms">
          <h2 className="mb-1 font-semibold">Earlier forms</h2>
          <ul className="space-y-1 text-sm">{list.map((g) => (
            <li key={g.id} className="flex items-center gap-2"><button type="button" className="min-w-0 flex-1 truncate text-left underline" onClick={() => setGuide(g)}>{g.title}</button>
              <button type="button" className="text-red-600 underline" onClick={() => remove(g.id)} aria-label={`Delete ${g.title}`}>Delete</button></li>
          ))}</ul>
        </section>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Official letters

const KINDS = [['rti', 'RTI application (Right to Information)'], ['complaint', 'Complaint to municipality / panchayat'], ['utility', 'Electricity / water / gas complaint'],
  ['police', 'Police complaint'], ['bank', 'Letter to the bank'], ['consumer', 'Consumer complaint to a company'], ['school', 'Letter to school / college'],
  ['employer', 'Letter to employer (leave, resignation…)'], ['other', 'Other formal letter']];
const TO_HINT = { rti: 'e.g. Public Information Officer, Kolkata Municipal Corporation', police: 'e.g. Officer-in-Charge, Gariahat Police Station', bank: 'e.g. Branch Manager, SBI Ballygunge branch', school: 'e.g. The Principal, ABC High School' };

function printLetter(l) {
  const w = window.open('', '_blank');
  if (!w) return;
  const pre = w.document.createElement('pre');
  pre.style.cssText = 'white-space:pre-wrap;font:15px/1.6 serif;margin:2cm';
  pre.textContent = l.body;
  w.document.title = l.title;
  w.document.body.appendChild(pre);
  w.print();
}

export function LettersTab() {
  const [f, setF] = useState({ kind: 'rti', language: 'en', to: '', subject: '', facts: '', fromName: '', fromAddress: '', place: '' });
  const [list, setList] = useState([]);
  const [open, setOpen] = useState(null);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  useEffect(() => { api('/api/india/letters').then((r) => setList(r.letters)).catch(() => {}); }, []);
  const set = (patch) => setF((cur) => ({ ...cur, ...patch }));

  async function draft(e) {
    e.preventDefault();
    setBusy('draft'); setMsg('');
    try { const r = await api('/api/india/letters', { method: 'POST', body: f }); setOpen(r.letter); setList((l) => [r.letter, ...l]); } catch (err) { setMsg(err.message); } finally { setBusy(''); }
  }
  async function saveEdits() {
    setBusy('save');
    try { const r = await api(`/api/india/letters/${open.id}`, { method: 'PATCH', body: { title: open.title, body: open.body } }); setList((l) => l.map((x) => (x.id === r.letter.id ? r.letter : x))); setMsg('Saved.'); } catch (err) { setMsg(err.message); } finally { setBusy(''); }
  }
  async function remove(id) {
    if (!window.confirm('Delete this letter?')) return;
    try { await api(`/api/india/letters/${id}`, { method: 'DELETE' }); setList((l) => l.filter((x) => x.id !== id)); if (open?.id === id) setOpen(null); } catch (err) { setMsg(err.message); }
  }
  function download(l) {
    const url = URL.createObjectURL(new Blob([l.body], { type: 'text/plain;charset=utf-8' }));
    Object.assign(document.createElement('a'), { href: url, download: `${l.title.replace(/[^\w\- ]+/g, '').trim() || 'letter'}.txt` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <div aria-label="Official letters" className="space-y-3">
      <form onSubmit={draft} className={`${card} space-y-2`}>
        <h2 className="font-semibold">✉️ Write an official letter or RTI</h2>
        <div className="flex flex-wrap gap-2">
          <select aria-label="Kind of letter" value={f.kind} onChange={(e) => set({ kind: e.target.value })} className={`${select} min-w-0 flex-1`}>{KINDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
          <LanguagePick value={f.language} onChange={(language) => set({ language })} label="Letter language" />
        </div>
        <input aria-label="To" required minLength={2} maxLength={300} value={f.to} onChange={(e) => set({ to: e.target.value })} placeholder={TO_HINT[f.kind] ?? 'To whom (office / person and address)'} className={input} />
        <input aria-label="Subject" maxLength={200} value={f.subject} onChange={(e) => set({ subject: e.target.value })} placeholder="Subject (optional)" className={input} />
        <textarea aria-label="What it is about" required minLength={10} maxLength={3000} rows={4} value={f.facts} onChange={(e) => set({ facts: e.target.value })}
          placeholder={f.kind === 'rti' ? 'What information do you want? e.g. The status of the road repair sanctioned for Ward 12 in 2025, and copies of the work order.' : 'What happened and what you want done'} className={input} />
        <div className="grid gap-2 sm:grid-cols-3">
          <input aria-label="Your name" maxLength={100} value={f.fromName} onChange={(e) => set({ fromName: e.target.value })} placeholder="Your name (optional)" className={input} />
          <input aria-label="Your address" maxLength={300} value={f.fromAddress} onChange={(e) => set({ fromAddress: e.target.value })} placeholder="Your address (optional)" className={input} />
          <input aria-label="Place" maxLength={80} value={f.place} onChange={(e) => set({ place: e.target.value })} placeholder="Place (optional)" className={input} />
        </div>
        <div className="flex items-center gap-3">
          <Button type="submit" disabled={busy === 'draft'}>{busy === 'draft' ? 'Writing…' : 'Write the letter'}</Button>
          <span className={small}>Anything you leave out is shown in [brackets] for you to fill in.</span>
        </div>
        {f.kind === 'rti' && <p className={small}>RTI: ₹10 fee (free with a BPL card); central government offices accept online RTIs at <a className="underline" href="https://rtionline.gov.in/" target="_blank" rel="noopener noreferrer">rtionline.gov.in ↗</a>. The office must reply within 30 days.</p>}
      </form>
      {msg && <p role="status" className="text-sm">{msg}</p>}
      {open && (
        <section className={`${card} space-y-2`} aria-label="Letter">
          <input aria-label="Letter title" value={open.title} maxLength={150} onChange={(e) => setOpen({ ...open, title: e.target.value })} className={`${input} font-semibold`} />
          <textarea aria-label="Letter text" rows={16} value={open.body} maxLength={19000} onChange={(e) => setOpen({ ...open, body: e.target.value })} className={`${input} font-serif`} />
          <div className="flex flex-wrap gap-2">
            <Button onClick={saveEdits} disabled={busy === 'save'}>{busy === 'save' ? 'Saving…' : 'Save changes'}</Button>
            <Button variant="outline" onClick={() => navigator.clipboard?.writeText(open.body).then(() => setMsg('Copied.'))}>Copy</Button>
            <Button variant="outline" onClick={() => download(open)}>Download</Button>
            <Button variant="outline" onClick={() => printLetter(open)}>Print</Button>
          </div>
        </section>
      )}
      {list.length > 0 && (
        <section className={card} aria-label="My letters">
          <h2 className="mb-1 font-semibold">My letters</h2>
          <ul className="space-y-1 text-sm">{list.map((l) => (
            <li key={l.id} className="flex items-center gap-2"><button type="button" className="min-w-0 flex-1 truncate text-left underline" onClick={() => setOpen(l)}>{l.title}</button>
              <span className={small}>{KINDS.find(([v]) => v === l.kind)?.[1].split(' (')[0]}</span>
              <button type="button" className="text-red-600 underline" onClick={() => remove(l.id)} aria-label={`Delete ${l.title}`}>Delete</button></li>
          ))}</ul>
        </section>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Calendar

export function CalendarTab() {
  const [holidays, setHolidays] = useState(null);
  const [reminders, setReminders] = useState([]);
  const [publicOnly, setPublicOnly] = useState(false);
  const [exam, setExam] = useState({ title: '', date: '', days: [7, 1] });
  const [msg, setMsg] = useState('');
  useEffect(() => {
    api('/api/india/holidays').then((r) => setHolidays(r.holidays)).catch((e) => { setHolidays([]); setMsg(e.message); });
    api('/api/india/reminders').then((r) => setReminders(r.reminders)).catch(() => {});
  }, []);
  const has = (title, date) => reminders.some((r) => r.title === title && r.date === date);

  async function add(body) {
    setMsg('');
    try { const r = await api('/api/india/reminders', { method: 'POST', body }); setReminders((l) => [...l, r.reminder].sort((a, b) => a.date.localeCompare(b.date))); return true; } catch (err) { setMsg(err.message); return false; }
  }
  async function remove(id) {
    try { await api(`/api/india/reminders/${id}`, { method: 'DELETE' }); setReminders((l) => l.filter((x) => x.id !== id)); } catch (err) { setMsg(err.message); }
  }
  const shown = (holidays ?? []).filter((h) => !publicOnly || h.publicHoliday).slice(0, 80);
  const months = [...new Set(shown.map((h) => h.date.slice(0, 7)))];

  return (
    <div aria-label="Calendar" className="space-y-3">
      <form onSubmit={async (e) => { e.preventDefault(); if (await add({ kind: 'exam', title: exam.title, date: exam.date, daysBefore: exam.days.length ? exam.days : [1] })) setExam({ title: '', date: '', days: [7, 1] }); }} className={`${card} space-y-2`}>
        <h2 className="font-semibold">📝 Exam countdown</h2>
        <div className="flex flex-wrap gap-2">
          <input aria-label="Exam name" required maxLength={120} value={exam.title} onChange={(e) => setExam({ ...exam, title: e.target.value })} placeholder="e.g. WBCHSE Physics" className={`${input} min-w-0 flex-1`} />
          <input aria-label="Exam date" type="date" required min={todayIso()} value={exam.date} onChange={(e) => setExam({ ...exam, date: e.target.value })} className={select} />
          <Button type="submit">Add</Button>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-sm"><span>Remind me</span>
          {[[7, 'a week before'], [1, 'the day before'], [0, 'on the day']].map(([n, l]) => (
            <label key={n} className="flex items-center gap-1"><input type="checkbox" checked={exam.days.includes(n)} onChange={(e) => setExam({ ...exam, days: e.target.checked ? [...exam.days, n] : exam.days.filter((x) => x !== n) })} />{l}</label>
          ))}
        </div>
      </form>
      {msg && <p role="status" className="text-sm">{msg}</p>}
      {reminders.length > 0 && (
        <section className={card} aria-label="My reminders">
          <h2 className="mb-1 font-semibold">My reminders</h2>
          <ul className="space-y-1 text-sm">{reminders.map((r) => {
            const d = daysUntil(r.date);
            return (
              <li key={r.id} className="flex items-center gap-2">
                <span>{r.kind === 'exam' ? '📝' : '🪔'}</span>
                <span className="min-w-0 flex-1 truncate">{r.title} · {longDate(r.date)}</span>
                <b className={d <= 7 ? 'text-red-600' : ''}>{d === 0 ? 'Today' : d === 1 ? 'Tomorrow' : `${d} days`}</b>
                <button type="button" className="text-red-600 underline" onClick={() => remove(r.id)} aria-label={`Remove ${r.title}`}>Remove</button>
              </li>
            );
          })}</ul>
          <p className={small}>Reminders come as notifications at 8 am.</p>
        </section>
      )}
      <section className={`${card} space-y-2`} aria-label="Festivals and holidays">
        <div className="flex items-center gap-2"><h2 className="mr-auto font-semibold">🪔 Festivals and holidays in India</h2>
          <label className="flex items-center gap-1 text-sm"><input type="checkbox" checked={publicOnly} onChange={(e) => setPublicOnly(e.target.checked)} />Public holidays only</label></div>
        {holidays === null ? <p className={small}>Loading…</p> : shown.length === 0 ? <p className={empty}>No holidays to show.</p> : months.map((m) => (
          <div key={m}>
            <h3 className="mt-2 text-sm font-semibold">{new Date(`${m}-15T12:00:00+05:30`).toLocaleDateString(dateLocale(), { month: 'long', year: 'numeric' })}</h3>
            <ul className="text-sm">{shown.filter((h) => h.date.startsWith(m)).map((h) => (
              <li key={`${h.date}-${h.name}`} className="flex items-center gap-2 py-0.5">
                <span className="w-24 shrink-0 text-stone-500">{longDate(h.date).split(',').slice(0, 2).join(',')}</span>
                <span className="min-w-0 flex-1">{h.name}{h.publicHoliday && <span className="ml-1 text-xs text-green-700 dark:text-green-400">public holiday</span>}{h.tentative && <span className="ml-1 text-xs text-amber-700">(date may change)</span>}</span>
                {has(h.name, h.date) ? <span className={small}>🔔 set</span>
                  : <button type="button" className="text-xs underline" onClick={() => add({ kind: 'festival', title: h.name, date: h.date, daysBefore: [1] })} aria-label={`Remind me: ${h.name}`}>🔔 Remind me</button>}
              </li>
            ))}</ul>
          </div>
        ))}
        <p className={small}>From Google&apos;s public &quot;Holidays in India&quot; calendar. State holidays differ: check your state&apos;s list.</p>
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Farmer mode

function CropCard({ g }) {
  const r = g.result;
  const LEVEL = { high: 'fairly sure', medium: 'not fully sure', low: 'not sure: show it to an expert' };
  return (
    <section className={`${card} space-y-2`} aria-label={`Crop check: ${g.title}`}>
      <h2 className="font-semibold">🌾 {r.crop}: {r.problem}</h2>
      <p className={small}>Confidence: {LEVEL[r.confidence]}</p>
      {[['What points to it', r.signs], ['Do this now', r.doNow], ['Organic / low-cost', r.organic], ['Prevent next time', r.prevent]].map(([h, items]) => items?.length > 0 && (
        <div key={h}><h3 className="text-sm font-semibold">{h}</h3><ul className="list-disc pl-5 text-sm">{items.map((x, i) => <li key={i}>{x}</li>)}</ul></div>
      ))}
      {r.chemical?.length > 0 && (
        <div><h3 className="text-sm font-semibold">If you use a chemical</h3>
          <ul className="list-disc pl-5 text-sm">{r.chemical.map((c, i) => <li key={i}><b>{c.name}</b> — {c.dose}{c.caution && <span className="text-amber-700 dark:text-amber-400"> ⚠ {c.caution}</span>}</li>)}</ul>
          <p className={small}>Always follow the label and ask your local agri-input dealer or agriculture officer.</p>
        </div>
      )}
      {r.seeExpert && <p className="text-sm"><b>See an expert:</b> {r.seeExpert}</p>}
      <p className="rounded-lg bg-green-50 p-2 text-sm dark:bg-green-900/30">📞 {r.helpline.name}: <a href={`tel:${r.helpline.phone.replace(/-/g, '')}`} className="font-semibold underline">{r.helpline.phone}</a> — {r.helpline.note}</p>
    </section>
  );
}

export function FarmerTab() {
  const [status, setStatus] = useState(null);
  const [place, setPlace] = useState('');
  const [weather, setWeather] = useState(null);
  const [language, setLanguage] = useState('bn');
  const [crop, setCrop] = useState('');
  const [guide, setGuide] = useState(null);
  const [mandi, setMandi] = useState({ state: 'West Bengal', district: '', commodity: '' });
  const [prices, setPrices] = useState(null);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  useEffect(() => {
    api('/api/india/farmer/status').then(setStatus).catch(() => {});
    setPlace(recall('lumen.farmPlace', ''));
  }, []);

  async function getWeather(e) {
    e?.preventDefault();
    setBusy('weather'); setMsg('');
    remember('lumen.farmPlace', place);
    try { setWeather(await api(`/api/india/farmer/weather?${new URLSearchParams({ place })}`)); } catch (err) { setMsg(err.message); } finally { setBusy(''); }
  }
  async function check(up) {
    setBusy('crop'); setMsg('');
    try { setGuide((await api('/api/india/farmer/crop', { method: 'POST', body: { uploadId: up.id, language, crop } })).guide); } catch (err) { setMsg(err.message); } finally { setBusy(''); }
  }
  async function getPrices(e) {
    e.preventDefault();
    setBusy('mandi'); setMsg('');
    try { setPrices(await api(`/api/india/farmer/mandi?${new URLSearchParams(mandi)}`)); } catch (err) { setMsg(err.message); } finally { setBusy(''); }
  }

  return (
    <div aria-label="Farmer mode" className="space-y-3">
      {msg && <p role="status" className="text-sm">{msg}</p>}
      <form onSubmit={getWeather} className={`${card} space-y-2`}>
        <h2 className="font-semibold">🌦 {weather ? `${weather.days.length}-day` : '7-day'} farm weather</h2>
        <div className="flex gap-2">
          <input aria-label="Village or town" required minLength={2} maxLength={80} value={place} onChange={(e) => setPlace(e.target.value)} placeholder="Your village or town, e.g. Bardhaman" className={`${input} min-w-0 flex-1`} />
          <Button type="submit" disabled={busy === 'weather'}>{busy === 'weather' ? '…' : 'Show'}</Button>
        </div>
        {weather && (
          <div aria-label="Farm forecast">
            <p className="text-sm font-medium">{weather.place}</p>
            <ul className="mt-1 divide-y divide-stone-100 text-sm dark:divide-stone-800">{weather.days.map((d) => (
              <li key={d.day} className="py-1.5">
                <span className="inline-block w-28 font-medium">{longDate(d.day).split(',').slice(0, 2).join(',')}</span>
                <span>{Math.round(d.min)}–{Math.round(d.max)}°C · 🌧 {d.rainChance ?? '–'}% ({d.rain} mm) · 💨 {Math.round(d.wind)} km/h</span>
                <p className="text-stone-600 dark:text-stone-400">{d.advice.join(' ')}</p>
              </li>
            ))}</ul>
            <p className={small}>Weather from <a href={weather.source.url} className="underline" target="_blank" rel="noopener noreferrer">{weather.source.name}</a>.</p>
          </div>
        )}
      </form>
      <div className={`${card} space-y-2`}>
        <h2 className="font-semibold">🌾 Crop doctor: photo of a sick plant</h2>
        <div className="flex flex-wrap gap-2">
          <input aria-label="Crop" maxLength={60} value={crop} onChange={(e) => setCrop(e.target.value)} placeholder="Crop (optional), e.g. paddy" className={`${input} min-w-0 flex-1`} />
          <LanguagePick value={language} onChange={setLanguage} label="Answer language" />
        </div>
        <PhotoPick label="Photo of the leaves or fruit" busy={busy === 'crop'} onUploaded={check} />
        <p className={small}>A close, sharp photo in daylight works best. The AI can be wrong: for spreading or serious problems, ask the Krishi Vigyan Kendra or call the free Kisan Call Centre {status?.helpline.phone ?? '1800-180-1551'}.</p>
      </div>
      {guide && <CropCard g={guide} />}
      <form onSubmit={getPrices} className={`${card} space-y-2`}>
        <h2 className="font-semibold">💰 Mandi prices</h2>
        {status && !status.mandi ? <p className="text-sm text-stone-600 dark:text-stone-400">Mandi prices are not set up on this server yet (they need a free data.gov.in key). Meanwhile, see <a className="underline" href="https://agmarknet.gov.in/" target="_blank" rel="noopener noreferrer">Agmarknet ↗</a> or <a className="underline" href="https://enam.gov.in/" target="_blank" rel="noopener noreferrer">e-NAM ↗</a>.</p> : (
          <>
            <div className="grid gap-2 sm:grid-cols-3">
              <input aria-label="Mandi state" required value={mandi.state} onChange={(e) => setMandi({ ...mandi, state: e.target.value })} className={input} />
              <input aria-label="District" value={mandi.district} onChange={(e) => setMandi({ ...mandi, district: e.target.value })} placeholder="District (optional)" className={input} />
              <input aria-label="Commodity" value={mandi.commodity} onChange={(e) => setMandi({ ...mandi, commodity: e.target.value })} placeholder="Crop, e.g. Rice (optional)" className={input} />
            </div>
            <Button type="submit" disabled={busy === 'mandi'}>{busy === 'mandi' ? '…' : 'Show prices'}</Button>
            {prices && (prices.prices.length === 0 ? <p className={small}>No prices found for that.</p> : (
              <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="text-left text-stone-500"><th>Date</th><th>Market</th><th>Crop</th><th className="text-right">Min</th><th className="text-right">Modal</th><th className="text-right">Max</th></tr></thead>
                <tbody>{prices.prices.slice(0, 40).map((p, i) => <tr key={i} className="border-t border-stone-100 dark:border-stone-800"><td>{p.date}</td><td>{p.market}, {p.district}</td><td>{p.commodity} <span className={small}>{p.variety}</span></td><td className="text-right">{p.min}</td><td className="text-right font-medium">{p.modal}</td><td className="text-right">{p.max}</td></tr>)}</tbody></table>
                <p className={small}>{prices.unit}. Source: <a className="underline" href={prices.source.url} target="_blank" rel="noopener noreferrer">{prices.source.name}</a>.</p></div>
            ))}
          </>
        )}
      </form>
      <p className="rounded-lg bg-green-50 p-3 text-sm dark:bg-green-900/30">📞 Kisan Call Centre: <a href="tel:18001801551" className="font-semibold underline">1800-180-1551</a> — free call, 6 am to 10 pm, in your language.</p>
    </div>
  );
}
