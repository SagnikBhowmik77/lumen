'use client';
import { dateLocale } from '@/lib/format';
// Phase T: built for India — scheme finder, form helper, official letters, festival & exam
// calendar, farmer mode. Each tab: the form on the left, what it makes on the right.
import { useEffect, useRef, useState } from 'react';
import { BellRing, CalendarDays, Camera, CloudSun, FileText, IndianRupee, Landmark, Leaf, PenLine, Phone, Sprout } from 'lucide-react';
import { api } from '@/lib/api';
import { uploadImage } from '@/lib/images';
import { Markdown } from '@/lib/markdown';
import { Button, cn } from '@/components/ui';
import { ExampleCard, Examples, Panel, PromptChips, SectionHead, StageEmpty, ToolLayout, field, fieldLabel, muted, tile } from './ToolKit';

const select = field.replace('w-full ', '');
const linkBtn = 'inline-flex items-center gap-1 text-sm font-medium text-lumen-700 underline-offset-2 hover:underline disabled:opacity-50 dark:text-lumen-300';
const box = 'rounded-2xl border border-line bg-surface-2 p-5 shadow-xs';
const helpline = 'flex items-start gap-2.5 rounded-2xl border border-success/25 bg-success/[0.07] p-4 text-sm text-ink-2';
const LANGS = [['en', 'English'], ['bn', 'বাংলা'], ['hi', 'हिन्दी']];
const remember = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode */ } };
const recall = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
const todayIso = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
const daysUntil = (date) => Math.round((new Date(`${date}T00:00:00+05:30`) - new Date(`${todayIso()}T00:00:00+05:30`)) / 86_400_000);
const longDate = (date) => new Date(`${date}T12:00:00+05:30`).toLocaleDateString(dateLocale(), { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

function LanguagePick({ value, onChange, label = 'Language' }) {
  return <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className={select}>{LANGS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>;
}

function Status({ msg }) {
  return msg ? <p role="status" className="rounded-xl border border-line bg-surface-2 px-4 py-2.5 text-sm text-ink-2">{msg}</p> : null;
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
      <Button onClick={() => pick.current?.click()} disabled={busy || sending}>
        <Camera aria-hidden className="mr-1.5 h-4 w-4" />{sending ? 'Uploading…' : busy ? 'Reading…' : label}
      </Button>
      {preview && <img src={preview} alt="Your photo" className="h-16 w-16 rounded-xl border border-line object-cover" />}
      {error && <span role="alert" className="text-sm text-danger">{error}</span>}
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
// What a result looks like. Shown only before the first search, marked as examples.
const SAMPLE_SCHEMES = [
  { name: 'PM-KISAN', level: 'Central', benefit: '₹6,000 a year to farmer families, paid in three instalments straight to the bank account.', why: 'You farm and are not an income-tax payer.' },
  { name: 'Ayushman Bharat (PM-JAY)', level: 'Central', benefit: 'Free hospital treatment up to ₹5 lakh a year per family at listed hospitals.', why: 'Your family income is low.' },
  { name: 'PM Ujjwala Yojana', level: 'Central', benefit: 'A free LPG connection for women in poor households.', why: 'You are a woman in a low-income home.' },
];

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

  const controls = (
    <Panel as="form" onSubmit={find} title="Find government schemes for you" Icon={Landmark}>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
        <label className="block"><span className={fieldLabel}>State</span><select aria-label="State" value={a.state} onChange={(e) => set({ state: e.target.value })} className={field}>{states.map((s) => <option key={s}>{s}</option>)}</select></label>
        <label className="block"><span className={fieldLabel}>Where you live</span><select aria-label="Area" value={a.area} onChange={(e) => set({ area: e.target.value })} className={field}><option value="rural">Village / rural</option><option value="urban">Town / city</option></select></label>
        <label className="block"><span className={fieldLabel}>Age</span><input aria-label="Age" type="number" min={0} max={120} required value={a.age} onChange={(e) => set({ age: e.target.value })} className={field} /></label>
        <label className="block"><span className={fieldLabel}>Gender</span><select aria-label="Gender" value={a.gender} onChange={(e) => set({ gender: e.target.value })} className={field}><option value="female">Female</option><option value="male">Male</option><option value="other">Other</option></select></label>
        <label className="block"><span className={fieldLabel}>Work</span><select aria-label="Work" value={a.occupation} onChange={(e) => set({ occupation: e.target.value })} className={field}>{OCCUPATIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
        <label className="block"><span className={fieldLabel}>Family income a year</span><select aria-label="Family income" value={a.income} onChange={(e) => set({ income: e.target.value })} className={field}>{INCOMES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
        <label className="block"><span className={fieldLabel}>Category</span><select aria-label="Category" value={a.category} onChange={(e) => set({ category: e.target.value })} className={field}><option value="general">General</option><option value="obc">OBC</option><option value="sc">SC</option><option value="st">ST</option></select></label>
      </div>
      <fieldset className="mt-4 space-y-1.5">
        <legend className={fieldLabel}>Tick what is true</legend>
        {YES_NO.map(([k, l]) => <label key={k} className="flex items-center gap-2 text-sm text-ink-2"><input type="checkbox" className="accent-lumen-600" checked={Boolean(a[k])} onChange={(e) => set({ [k]: e.target.checked })} />{l}</label>)}
      </fieldset>
      <Button type="submit" className="mt-4 w-full" disabled={busy === 'find'}>{busy === 'find' ? 'Finding…' : 'Find schemes'}</Button>
      <p className={cn(muted, 'mt-2')}>Your answers stay on this device; nothing is saved on the server.</p>
    </Panel>
  );

  return (
    <div aria-label="Scheme finder">
      <ToolLayout controls={controls}>
        <Status msg={msg} />
        {result ? (
          <section aria-label="Schemes for you" className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="mr-auto text-lg font-semibold tracking-[-0.015em] text-ink">{result.schemes.length} scheme(s) may fit you</h2>
              {result.schemes.length > 0 && <>
                <Button variant="outline" disabled={Boolean(busy)} onClick={() => explain('bn')}>{busy === 'bn' ? '…' : 'বাংলায় বুঝিয়ে বলো'}</Button>
                <Button variant="outline" disabled={Boolean(busy)} onClick={() => explain('hi')}>{busy === 'hi' ? '…' : 'हिन्दी में समझाओ'}</Button>
              </>}
            </div>
            <p className={muted}>A first check from your answers, not a promise: rules and amounts change, so always confirm on the official site before applying. Never pay an agent to apply for a free scheme.</p>
            {explained && <div className={cn(box, 'text-sm')} aria-label="Explained"><Markdown text={explained} /></div>}
            <ul className="grid gap-3 xl:grid-cols-2">
              {result.schemes.map((s) => (
                <li key={s.id} className={cn(tile, 'flex flex-col')} aria-label={s.name}>
                  <div className="flex flex-wrap items-start gap-2">
                    <p className="min-w-0 flex-1 font-semibold text-ink">{s.name}</p>
                    <span className="rounded-full bg-ink/[0.06] px-2 py-0.5 text-2xs font-semibold text-ink-2">{s.level === 'state' ? s.state : 'Central'}</span>
                  </div>
                  <p className={muted}>{s.ministry}</p>
                  <p className="mt-2 text-sm text-ink-2">{s.benefit}</p>
                  <p className="mt-2 text-sm text-success">✓ {s.why}</p>
                  <div className="mt-auto flex flex-wrap items-center gap-3 pt-3">
                    <a href={s.link} target="_blank" rel="noopener noreferrer" className={linkBtn}>Official site ↗</a>
                    {s.also && <a href={s.also} target="_blank" rel="noopener noreferrer" className="text-xs text-ink-2 underline">Check your name ↗</a>}
                  </div>
                </li>
              ))}
            </ul>
            {result.hidden > 0 && <p className={muted}>{result.hidden} more scheme(s) matched but are hidden because their official site is not answering right now.</p>}
            <div className={box}><p className="text-sm text-ink-2"><a href={result.more.link} target="_blank" rel="noopener noreferrer" className={linkBtn}>{result.more.name} ↗</a> — {result.more.benefit}</p></div>
          </section>
        ) : (
          <>
            <StageEmpty Icon={Landmark} title="Which schemes are meant for you?" body="Answer a few questions on the left and press Find schemes. You get central and state schemes that fit, each with its official site, and can have them explained in Bengali or Hindi." />
            <Examples title="What a match looks like" note="Real schemes, but not checked against your answers yet.">
              <div className="grid gap-3 xl:grid-cols-3">
                {SAMPLE_SCHEMES.map((s) => (
                  <ExampleCard key={s.name}>
                    <p className="font-semibold text-ink">{s.name} <span className="ml-1 text-2xs font-semibold text-ink-3">{s.level}</span></p>
                    <p className="mt-1.5 text-ink-2">{s.benefit}</p>
                    <p className="mt-1.5 text-success">✓ {s.why}</p>
                  </ExampleCard>
                ))}
              </div>
            </Examples>
          </>
        )}
      </ToolLayout>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Form helper

function FormGuide({ g }) {
  const r = g.result;
  return (
    <section className={cn(box, 'space-y-3')} aria-label={`Form: ${g.title}`}>
      <h2 className="flex items-center gap-2 text-lg font-semibold tracking-[-0.015em] text-ink"><FileText aria-hidden className="h-5 w-5 text-lumen-600 dark:text-lumen-400" />{r.title}</h2>
      {r.purpose && <p className="text-sm text-ink-2">{r.purpose}</p>}
      <ol className="grid gap-2 xl:grid-cols-2">
        {r.fields.map((f, i) => (
          <li key={i} className="rounded-xl border border-line bg-surface-1 p-3 text-sm">
            <p className="font-medium text-ink">{i + 1}. {f.label} {f.required && <span className="ml-1 rounded bg-danger/10 px-1 text-xs text-danger">required</span>}</p>
            {f.meaning && <p className="mt-1 text-ink-2">{f.meaning}</p>}
            {f.howToFill && <p className="mt-1 text-ink-2">✍️ {f.howToFill}</p>}
            {f.example && <p className={muted}>e.g. {f.example}</p>}
          </li>
        ))}
      </ol>
      {r.documents?.length > 0 && <div><h3 className="text-sm font-semibold text-ink">Documents to attach</h3><ul className="list-disc pl-5 text-sm text-ink-2">{r.documents.map((d, i) => <li key={i}>{d}</li>)}</ul></div>}
      {r.tips?.length > 0 && <div><h3 className="text-sm font-semibold text-ink">Tips</h3><ul className="list-disc pl-5 text-sm text-ink-2">{r.tips.map((d, i) => <li key={i}>{d}</li>)}</ul></div>}
      {r.submitTo && <p className="text-sm text-ink-2"><b className="text-ink">Submit to:</b> {r.submitTo}</p>}
    </section>
  );
}

const SAMPLE_FIELDS = [
  { label: 'Name of applicant', how: 'Your name exactly as on your Aadhaar card, in BLOCK LETTERS.' },
  { label: 'Father’s / husband’s name', how: 'Write the full name; no titles like Sri or Late.' },
  { label: 'Annual family income', how: 'Total income of everyone in the household for the last year, in figures and words.' },
];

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
  const controls = (
    <Panel title="Understand a government form" Icon={FileText}>
      <p className="text-sm text-ink-2">Take a clear photo of the whole form page. Lumen explains every field and what to write.</p>
      <label className="mt-4 block"><span className={fieldLabel}>Explain in</span><LanguagePick value={language} onChange={setLanguage} label="Explanation language" /></label>
      <div className="mt-4"><PhotoPick label="Photo of the form" busy={busy} onUploaded={read} /></div>
      <p className={cn(muted, 'mt-4')}>🔒 Lumen explains the fields; it never fills in or repeats your Aadhaar, PAN, bank or phone numbers. Fill those in yourself.</p>
    </Panel>
  );
  return (
    <div aria-label="Form helper">
      <ToolLayout controls={controls}>
        <Status msg={msg} />
        {guide ? <FormGuide g={guide} /> : <StageEmpty Icon={FileText} title="Photograph a form, get a plain guide." body="Income certificate, caste certificate, scholarship, ration card: Lumen reads the photo and tells you, field by field, what each box means and what to write." />}
        {list.length > 0 && (
          <section className={box} aria-label="Earlier forms">
            <SectionHead title="Earlier forms" count={list.length} />
            <ul className="divide-y divide-line text-sm">{list.map((g) => (
              <li key={g.id} className="flex items-center gap-2 py-2"><button type="button" className="min-w-0 flex-1 truncate text-left text-ink hover:underline" onClick={() => setGuide(g)}>{g.title}</button>
                <button type="button" className="text-xs text-danger hover:underline" onClick={() => remove(g.id)} aria-label={`Delete ${g.title}`}>Delete</button></li>
            ))}</ul>
          </section>
        )}
        {!guide && list.length === 0 && (
          <Examples title="What a guide looks like" note="From an income certificate form.">
            <div className="grid gap-3 xl:grid-cols-3">
              {SAMPLE_FIELDS.map((f, i) => (
                <ExampleCard key={f.label}><p className="font-medium text-ink">{i + 1}. {f.label}</p><p className="mt-1 text-ink-2">✍️ {f.how}</p></ExampleCard>
              ))}
            </div>
          </Examples>
        )}
      </ToolLayout>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Official letters

const KINDS = [['rti', 'RTI application (Right to Information)'], ['complaint', 'Complaint to municipality / panchayat'], ['utility', 'Electricity / water / gas complaint'],
  ['police', 'Police complaint'], ['bank', 'Letter to the bank'], ['consumer', 'Consumer complaint to a company'], ['school', 'Letter to school / college'],
  ['employer', 'Letter to employer (leave, resignation…)'], ['other', 'Other formal letter']];
const TO_HINT = { rti: 'e.g. Public Information Officer, Kolkata Municipal Corporation', police: 'e.g. Officer-in-Charge, Gariahat Police Station', bank: 'e.g. Branch Manager, SBI Ballygunge branch', school: 'e.g. The Principal, ABC High School' };
const FACT_IDEAS = {
  rti: ['The status of the road repair sanctioned for my ward, and copies of the work order.', 'Why my ration card application from March is still pending.'],
  complaint: ['The street light outside my house has not worked for three weeks.', 'Garbage has not been collected from our lane for ten days.'],
  utility: ['My electricity bill this month is three times the usual amount.'],
  bank: ['Please update my mobile number on my savings account.'],
  employer: ['I need three days of leave next week for a family wedding.'],
};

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

  const controls = (
    <Panel as="form" onSubmit={draft} title="Write an official letter or RTI" Icon={PenLine}>
      <div className="space-y-3">
        <div className="flex flex-wrap gap-2">
          <select aria-label="Kind of letter" value={f.kind} onChange={(e) => set({ kind: e.target.value })} className={`${select} min-w-0 flex-1`}>{KINDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
          <LanguagePick value={f.language} onChange={(language) => set({ language })} label="Letter language" />
        </div>
        <input aria-label="To" required minLength={2} maxLength={300} value={f.to} onChange={(e) => set({ to: e.target.value })} placeholder={TO_HINT[f.kind] ?? 'To whom (office / person and address)'} className={field} />
        <input aria-label="Subject" maxLength={200} value={f.subject} onChange={(e) => set({ subject: e.target.value })} placeholder="Subject (optional)" className={field} />
        <textarea aria-label="What it is about" required minLength={10} maxLength={3000} rows={5} value={f.facts} onChange={(e) => set({ facts: e.target.value })}
          placeholder={f.kind === 'rti' ? 'What information do you want? e.g. The status of the road repair sanctioned for Ward 12 in 2025, and copies of the work order.' : 'What happened and what you want done'} className={field} />
        {FACT_IDEAS[f.kind] && <PromptChips prompts={FACT_IDEAS[f.kind]} onPick={(facts) => set({ facts })} />}
        <input aria-label="Your name" maxLength={100} value={f.fromName} onChange={(e) => set({ fromName: e.target.value })} placeholder="Your name (optional)" className={field} />
        <div className="grid gap-2 sm:grid-cols-2">
          <input aria-label="Your address" maxLength={300} value={f.fromAddress} onChange={(e) => set({ fromAddress: e.target.value })} placeholder="Your address (optional)" className={field} />
          <input aria-label="Place" maxLength={80} value={f.place} onChange={(e) => set({ place: e.target.value })} placeholder="Place (optional)" className={field} />
        </div>
        <Button type="submit" className="w-full" disabled={busy === 'draft'}>{busy === 'draft' ? 'Writing…' : 'Write the letter'}</Button>
        <p className={muted}>Anything you leave out is shown in [brackets] for you to fill in.</p>
        {f.kind === 'rti' && <p className={muted}>RTI: ₹10 fee (free with a BPL card); central government offices accept online RTIs at <a className="underline" href="https://rtionline.gov.in/" target="_blank" rel="noopener noreferrer">rtionline.gov.in ↗</a>. The office must reply within 30 days.</p>}
      </div>
    </Panel>
  );

  return (
    <div aria-label="Official letters">
      <ToolLayout controls={controls}>
        <Status msg={msg} />
        {open ? (
          <section className={cn(box, 'space-y-3')} aria-label="Letter">
            <input aria-label="Letter title" value={open.title} maxLength={150} onChange={(e) => setOpen({ ...open, title: e.target.value })} className={`${field} font-semibold`} />
            <textarea aria-label="Letter text" rows={20} value={open.body} maxLength={19000} onChange={(e) => setOpen({ ...open, body: e.target.value })} className={`${field} font-serif leading-relaxed`} />
            <div className="flex flex-wrap gap-2">
              <Button onClick={saveEdits} disabled={busy === 'save'}>{busy === 'save' ? 'Saving…' : 'Save changes'}</Button>
              <Button variant="outline" onClick={() => navigator.clipboard?.writeText(open.body).then(() => setMsg('Copied.'))}>Copy</Button>
              <Button variant="outline" onClick={() => download(open)}>Download</Button>
              <Button variant="outline" onClick={() => printLetter(open)}>Print</Button>
            </div>
          </section>
        ) : <StageEmpty Icon={PenLine} title="Say what happened; get a proper letter." body="RTI applications, complaints to the municipality, the bank, the police or your school, in English, Bengali or Hindi. Edit it, then copy, download or print." />}
        {list.length > 0 && (
          <section className={box} aria-label="My letters">
            <SectionHead title="My letters" count={list.length} />
            <ul className="divide-y divide-line text-sm">{list.map((l) => (
              <li key={l.id} className="flex items-center gap-2 py-2"><button type="button" className="min-w-0 flex-1 truncate text-left text-ink hover:underline" onClick={() => setOpen(l)}>{l.title}</button>
                <span className={muted}>{KINDS.find(([v]) => v === l.kind)?.[1].split(' (')[0]}</span>
                <button type="button" className="text-xs text-danger hover:underline" onClick={() => remove(l.id)} aria-label={`Delete ${l.title}`}>Delete</button></li>
            ))}</ul>
          </section>
        )}
        {!open && list.length === 0 && (
          <Examples title="How a draft starts" note="Lumen fills in the format; you check the facts.">
            <ExampleCard className="font-serif leading-relaxed text-ink-2">
              <p>To<br />The Public Information Officer,<br />Kolkata Municipal Corporation</p>
              <p className="mt-3"><b className="text-ink">Subject:</b> Request for information under Section 6(1) of the RTI Act, 2005</p>
              <p className="mt-3">Sir/Madam,<br />I would like the following information about the road repair sanctioned for Ward 12…</p>
            </ExampleCard>
          </Examples>
        )}
      </ToolLayout>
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
  const next = shown.filter((h) => daysUntil(h.date) >= 0).slice(0, 3);

  const controls = (
    <>
      <Panel as="form" onSubmit={async (e) => { e.preventDefault(); if (await add({ kind: 'exam', title: exam.title, date: exam.date, daysBefore: exam.days.length ? exam.days : [1] })) setExam({ title: '', date: '', days: [7, 1] }); }} title="Exam countdown" Icon={CalendarDays}>
        <div className="space-y-3">
          <input aria-label="Exam name" required maxLength={120} value={exam.title} onChange={(e) => setExam({ ...exam, title: e.target.value })} placeholder="e.g. WBCHSE Physics" className={field} />
          <div className="flex gap-2">
            <input aria-label="Exam date" type="date" required min={todayIso()} value={exam.date} onChange={(e) => setExam({ ...exam, date: e.target.value })} className={`${field} min-w-0 flex-1`} />
            <Button type="submit">Add</Button>
          </div>
          <fieldset className="space-y-1.5"><legend className={fieldLabel}>Remind me</legend>
            {[[7, 'a week before'], [1, 'the day before'], [0, 'on the day']].map(([n, l]) => (
              <label key={n} className="flex items-center gap-2 text-sm text-ink-2"><input type="checkbox" className="accent-lumen-600" checked={exam.days.includes(n)} onChange={(e) => setExam({ ...exam, days: e.target.checked ? [...exam.days, n] : exam.days.filter((x) => x !== n) })} />{l}</label>
            ))}
          </fieldset>
        </div>
      </Panel>
      <section className={box} aria-label="My reminders">
        <SectionHead title="My reminders" count={reminders.length || null} />
        {reminders.length === 0 ? <p className={muted}>None yet. Add an exam above, or press Remind me next to a festival.</p> : (
          <ul className="divide-y divide-line text-sm">{reminders.map((r) => {
            const d = daysUntil(r.date);
            return (
              <li key={r.id} className="flex items-center gap-2 py-2">
                {r.kind === 'exam' ? <CalendarDays aria-hidden className="h-4 w-4 shrink-0 text-ink-3" /> : <BellRing aria-hidden className="h-4 w-4 shrink-0 text-ink-3" />}
                <span className="min-w-0 flex-1 truncate text-ink">{r.title} · <span className="text-ink-3">{longDate(r.date)}</span></span>
                <b className={cn('tabular', d <= 7 ? 'text-danger' : 'text-ink')}>{d === 0 ? 'Today' : d === 1 ? 'Tomorrow' : `${d} days`}</b>
                <button type="button" className="text-xs text-danger hover:underline" onClick={() => remove(r.id)} aria-label={`Remove ${r.title}`}>Remove</button>
              </li>
            );
          })}</ul>
        )}
        <p className={cn(muted, 'mt-2')}>Reminders come as notifications at 8 am.</p>
      </section>
    </>
  );

  return (
    <div aria-label="Calendar">
      <ToolLayout controls={controls}>
        <Status msg={msg} />
        {next.length > 0 && (
          <section aria-label="Coming up">
            <SectionHead title="Coming up" />
            <ul className="grid gap-3 sm:grid-cols-3">{next.map((h) => {
              const d = daysUntil(h.date);
              return (
                <li key={`${h.date}-${h.name}`} className={tile}>
                  <p className="tabular text-3xl font-semibold tracking-[-0.03em] text-ink">{d === 0 ? 'Today' : d}{d > 0 && <span className="ml-1 text-sm font-medium text-ink-3">{d === 1 ? 'day' : 'days'}</span>}</p>
                  <p className="mt-2 truncate font-medium text-ink">{h.name}</p>
                  <p className={muted}>{longDate(h.date)}{h.publicHoliday ? ' · public holiday' : ''}</p>
                </li>
              );
            })}</ul>
          </section>
        )}
        <section className={box} aria-label="Festivals and holidays">
          <SectionHead title="Festivals and holidays in India">
            <label className="flex items-center gap-1.5 text-xs text-ink-2"><input type="checkbox" className="accent-lumen-600" checked={publicOnly} onChange={(e) => setPublicOnly(e.target.checked)} />Public holidays only</label>
          </SectionHead>
          {holidays === null ? <p className={muted}>Loading…</p> : shown.length === 0 ? <p className="empty-state compact">No holidays to show.</p> : (
            <div className="grid gap-x-8 gap-y-4 xl:grid-cols-2">
              {months.map((m) => (
                <div key={m}>
                  <h3 className="mb-1 text-xs font-semibold uppercase tracking-wider text-ink-3">{new Date(`${m}-15T12:00:00+05:30`).toLocaleDateString(dateLocale(), { month: 'long', year: 'numeric' })}</h3>
                  <ul className="divide-y divide-line text-sm">{shown.filter((h) => h.date.startsWith(m)).map((h) => (
                    <li key={`${h.date}-${h.name}`} className="flex items-center gap-2 py-1.5">
                      <span className="tabular w-24 shrink-0 text-ink-3">{longDate(h.date).split(',').slice(0, 2).join(',')}</span>
                      <span className="min-w-0 flex-1 text-ink">{h.name}{h.publicHoliday && <span className="ml-1.5 text-xs text-success">public holiday</span>}{h.tentative && <span className="ml-1.5 text-xs text-warning">(date may change)</span>}</span>
                      {has(h.name, h.date) ? <span className={muted}>🔔 set</span>
                        : <button type="button" className="shrink-0 text-xs text-lumen-700 hover:underline dark:text-lumen-300" onClick={() => add({ kind: 'festival', title: h.name, date: h.date, daysBefore: [1] })} aria-label={`Remind me: ${h.name}`}>Remind me</button>}
                    </li>
                  ))}</ul>
                </div>
              ))}
            </div>
          )}
          <p className={cn(muted, 'mt-3')}>From Google&apos;s public &quot;Holidays in India&quot; calendar. State holidays differ: check your state&apos;s list.</p>
        </section>
      </ToolLayout>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Farmer mode

function CropCard({ g }) {
  const r = g.result;
  const LEVEL = { high: 'fairly sure', medium: 'not fully sure', low: 'not sure: show it to an expert' };
  return (
    <section className={cn(box, 'space-y-3')} aria-label={`Crop check: ${g.title}`}>
      <h2 className="flex items-center gap-2 text-lg font-semibold tracking-[-0.015em] text-ink"><Leaf aria-hidden className="h-5 w-5 text-success" />{r.crop}: {r.problem}</h2>
      <p className={muted}>Confidence: {LEVEL[r.confidence]}</p>
      <div className="grid gap-3 xl:grid-cols-2">
        {[['What points to it', r.signs], ['Do this now', r.doNow], ['Organic / low-cost', r.organic], ['Prevent next time', r.prevent]].map(([h, items]) => items?.length > 0 && (
          <div key={h} className="rounded-xl border border-line bg-surface-1 p-3"><h3 className="text-sm font-semibold text-ink">{h}</h3><ul className="mt-1 list-disc pl-5 text-sm text-ink-2">{items.map((x, i) => <li key={i}>{x}</li>)}</ul></div>
        ))}
      </div>
      {r.chemical?.length > 0 && (
        <div><h3 className="text-sm font-semibold text-ink">If you use a chemical</h3>
          <ul className="list-disc pl-5 text-sm text-ink-2">{r.chemical.map((c, i) => <li key={i}><b className="text-ink">{c.name}</b> — {c.dose}{c.caution && <span className="text-warning"> ⚠ {c.caution}</span>}</li>)}</ul>
          <p className={muted}>Always follow the label and ask your local agri-input dealer or agriculture officer.</p>
        </div>
      )}
      {r.seeExpert && <p className="text-sm text-ink-2"><b className="text-ink">See an expert:</b> {r.seeExpert}</p>}
      <p className={helpline}><Phone aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-success" /><span>{r.helpline.name}: <a href={`tel:${r.helpline.phone.replace(/-/g, '')}`} className="font-semibold text-ink underline">{r.helpline.phone}</a> — {r.helpline.note}</span></p>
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

  const controls = (
    <>
      <Panel as="form" onSubmit={getWeather} title={`${weather ? `${weather.days.length}-day` : '7-day'} farm weather`} Icon={CloudSun}>
        <div className="flex gap-2">
          <input aria-label="Village or town" required minLength={2} maxLength={80} value={place} onChange={(e) => setPlace(e.target.value)} placeholder="Your village or town, e.g. Bardhaman" className={`${field} min-w-0 flex-1`} />
          <Button type="submit" disabled={busy === 'weather'}>{busy === 'weather' ? '…' : 'Show'}</Button>
        </div>
      </Panel>
      <Panel title="Crop doctor: photo of a sick plant" Icon={Leaf}>
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <input aria-label="Crop" maxLength={60} value={crop} onChange={(e) => setCrop(e.target.value)} placeholder="Crop (optional), e.g. paddy" className={`${field} min-w-0 flex-1`} />
            <LanguagePick value={language} onChange={setLanguage} label="Answer language" />
          </div>
          <PhotoPick label="Photo of the leaves or fruit" busy={busy === 'crop'} onUploaded={check} />
          <p className={muted}>A close, sharp photo in daylight works best. The AI can be wrong: for spreading or serious problems, ask the Krishi Vigyan Kendra or call the free Kisan Call Centre {status?.helpline.phone ?? '1800-180-1551'}.</p>
        </div>
      </Panel>
      <Panel as="form" onSubmit={getPrices} title="Mandi prices" Icon={IndianRupee}>
        {status && !status.mandi ? <p className="text-sm text-ink-2">Mandi prices are not set up on this server yet (they need a free data.gov.in key). Meanwhile, see <a className="underline" href="https://agmarknet.gov.in/" target="_blank" rel="noopener noreferrer">Agmarknet ↗</a> or <a className="underline" href="https://enam.gov.in/" target="_blank" rel="noopener noreferrer">e-NAM ↗</a>.</p> : (
          <div className="space-y-2">
            <input aria-label="Mandi state" required value={mandi.state} onChange={(e) => setMandi({ ...mandi, state: e.target.value })} className={field} />
            <div className="grid gap-2 sm:grid-cols-2">
              <input aria-label="District" value={mandi.district} onChange={(e) => setMandi({ ...mandi, district: e.target.value })} placeholder="District (optional)" className={field} />
              <input aria-label="Commodity" value={mandi.commodity} onChange={(e) => setMandi({ ...mandi, commodity: e.target.value })} placeholder="Crop, e.g. Rice (optional)" className={field} />
            </div>
            <Button type="submit" className="w-full" disabled={busy === 'mandi'}>{busy === 'mandi' ? '…' : 'Show prices'}</Button>
          </div>
        )}
      </Panel>
      <p className={helpline}><Phone aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-success" /><span>Kisan Call Centre: <a href="tel:18001801551" className="font-semibold text-ink underline">1800-180-1551</a> — free call, 6 am to 10 pm, in your language.</span></p>
    </>
  );

  return (
    <div aria-label="Farmer mode">
      <ToolLayout controls={controls}>
        <Status msg={msg} />
        {!weather && !guide && !prices && (
          <StageEmpty Icon={Sprout} title="Weather, crop health and prices in one place." body="Type your village for a 7-day forecast that says when to spray and when not to. Photograph a sick leaf for a likely cause and what to do." />
        )}
        {weather && (
          <section className={box} aria-label="Farm forecast">
            <SectionHead title={weather.place} />
            <ul className="grid gap-2 sm:grid-cols-2 2xl:grid-cols-3">{weather.days.map((d) => (
              <li key={d.day} className="rounded-xl border border-line bg-surface-1 p-3 text-sm">
                <p className="font-medium text-ink">{longDate(d.day).split(',').slice(0, 2).join(',')}</p>
                <p className="tabular mt-0.5 text-ink-2">{Math.round(d.min)}–{Math.round(d.max)}°C · 🌧 {d.rainChance ?? '–'}% ({d.rain} mm) · 💨 {Math.round(d.wind)} km/h</p>
                <p className="mt-1.5 text-ink-2">{d.advice.join(' ')}</p>
              </li>
            ))}</ul>
            <p className={cn(muted, 'mt-3')}>Weather from <a href={weather.source.url} className="underline" target="_blank" rel="noopener noreferrer">{weather.source.name}</a>.</p>
          </section>
        )}
        {guide && <CropCard g={guide} />}
        {prices && (
          <section className={box} aria-label="Mandi price list">
            <SectionHead title="Mandi prices" count={prices.prices.length || null} />
            {prices.prices.length === 0 ? <p className={muted}>No prices found for that.</p> : (
              <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="text-left text-xs text-ink-3"><th className="py-1.5">Date</th><th>Market</th><th>Crop</th><th className="text-right">Min</th><th className="text-right">Modal</th><th className="text-right">Max</th></tr></thead>
                <tbody>{prices.prices.slice(0, 40).map((p, i) => <tr key={i} className="border-t border-line text-ink-2"><td className="py-1.5">{p.date}</td><td>{p.market}, {p.district}</td><td>{p.commodity} <span className={muted}>{p.variety}</span></td><td className="tabular text-right">{p.min}</td><td className="tabular text-right font-medium text-ink">{p.modal}</td><td className="tabular text-right">{p.max}</td></tr>)}</tbody></table>
                <p className={cn(muted, 'mt-2')}>{prices.unit}. Source: <a className="underline" href={prices.source.url} target="_blank" rel="noopener noreferrer">{prices.source.name}</a>.</p></div>
            )}
          </section>
        )}
        {!weather && !guide && (
          <Examples title="What the forecast tells you" note="Advice is worked out from the real forecast for your place.">
            <div className="grid gap-3 sm:grid-cols-2">
              <ExampleCard><p className="font-medium text-ink">Tue, 9 Dec</p><p className="tabular text-ink-2">16–27°C · 🌧 10% (0 mm) · 💨 8 km/h</p><p className="mt-1.5 text-ink-2">Calm and dry: a good day for spraying.</p></ExampleCard>
              <ExampleCard><p className="font-medium text-ink">Wed, 10 Dec</p><p className="tabular text-ink-2">18–25°C · 🌧 80% (12 mm) · 💨 14 km/h</p><p className="mt-1.5 text-ink-2">Rain likely: do not spray or apply fertiliser.</p></ExampleCard>
            </div>
          </Examples>
        )}
      </ToolLayout>
    </div>
  );
}
