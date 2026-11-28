'use client';
// Phase Z2 admin: change the app without a redeploy. Each card saves its own section to
// PATCH /api/admin/runtime; "Reset to defaults" sends null (back to the server's .env values).
import { useEffect, useRef, useState } from 'react';
import { Mail, Palette, Plus, RotateCcw, Scale, ShieldBan, Sparkles, Trash2, Users2, Wand2 } from 'lucide-react';
import { api } from '@/lib/api';
import { imageUrl, uploadImage } from '@/lib/images';
import { markdownToHtml } from '@/lib/markdown';
import { Button, cn } from './ui';

function Card({ icon: Icon, title, hint, children }) {
  return (
    <section aria-label={title} className="rounded-xl border border-line bg-surface-2 p-5">
      <h2 className="flex items-center gap-2 font-semibold"><Icon aria-hidden className="h-4 w-4 text-lumen-600 dark:text-lumen-400" />{title}</h2>
      {hint && <p className="mt-1 text-sm text-ink-3">{hint}</p>}
      <div className="mt-4 space-y-3">{children}</div>
    </section>
  );
}
const Field = ({ label, children, hint }) => (
  <label className="block text-sm"><span className="mb-1 block font-medium">{label}</span>{children}{hint && <span className="mt-1 block text-xs text-ink-3">{hint}</span>}</label>
);

// Save / Reset row with its own status.
function SaveRow({ section, onSaved, value }) {
  const [state, setState] = useState('');
  const send = async (v) => {
    setState('Saving…');
    try { const r = await api('/api/admin/runtime', { method: 'PATCH', body: { [section]: v } }); onSaved(r, v === null); setState(v === null ? 'Back to defaults' : 'Saved'); } catch (err) { setState(err.message); }
  };
  return (
    <div className="flex flex-wrap items-center gap-2 pt-1">
      <Button size="sm" onClick={() => send(value())}>Save</Button>
      <Button size="sm" variant="ghost" onClick={() => send(null)} className="gap-1"><RotateCcw aria-hidden className="h-3.5 w-3.5" />Reset to defaults</Button>
      {state && <span role="status" className="text-xs text-ink-3">{state}</span>}
    </div>
  );
}
const saveSection = async (section, v, onSaved) => onSaved(await api('/api/admin/runtime', { method: 'PATCH', body: { [section]: v } }), false);

function ModelsAndLimits({ data, onSaved }) {
  const e = data.effective;
  const [f, setF] = useState({ chat: e.models.chat, fast: e.models.fast, fallbacks: e.models.fallbacks.join(', '), daily: e.limits.daily, aiPerMinute: e.limits.aiPerMinute, houseRules: e.prompt.houseRules });
  const set = (k) => (ev) => setF((x) => ({ ...x, [k]: ev.target.value }));
  return (
    <>
      <Card icon={Wand2} title="System prompt" hint="Extra rules added to every chat, for everyone. Keep them short and clear.">
        <Field label="House rules"><textarea aria-label="House rules" rows={4} maxLength={2000} value={f.houseRules} onChange={set('houseRules')} placeholder="e.g. Never give medicine doses; suggest a doctor instead." className="w-full" /></Field>
        <SaveRow section="prompt" onSaved={onSaved} value={() => ({ houseRules: f.houseRules })} />
      </Card>
      <Card icon={Sparkles} title="Models" hint="Gemini model ids, tried in this order when one is busy or out of free quota.">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Main chat model"><input aria-label="Main chat model" value={f.chat} onChange={set('chat')} className="w-full font-mono" /></Field>
          <Field label="Fast model" hint="Titles, chips, fast mode, low-quota mode."><input aria-label="Fast model" value={f.fast} onChange={set('fast')} className="w-full font-mono" /></Field>
        </div>
        <Field label="Fallbacks, in order" hint="Comma-separated."><input aria-label="Fallback models" value={f.fallbacks} onChange={set('fallbacks')} className="w-full font-mono" /></Field>
        <SaveRow section="models" onSaved={onSaved} value={() => ({ chat: f.chat.trim(), fast: f.fast.trim(), fallbacks: f.fallbacks.split(',').map((x) => x.trim()).filter(Boolean) })} />
      </Card>
      <Card icon={ShieldBan} title="Limits" hint="Free messages a day per person, and AI requests a minute per person (protects the free quota).">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Free messages a day"><input aria-label="Free messages a day" type="number" min={1} max={1000} value={f.daily} onChange={set('daily')} className="w-full" /></Field>
          <Field label="AI requests a minute"><input aria-label="AI requests a minute" type="number" min={1} max={300} value={f.aiPerMinute} onChange={set('aiPerMinute')} className="w-full" /></Field>
        </div>
        <SaveRow section="limits" onSaved={onSaved} value={() => ({ daily: Number(f.daily), aiPerMinute: Number(f.aiPerMinute) })} />
      </Card>
    </>
  );
}

function Plans({ data, onSaved }) {
  const p = data.effective.plans;
  const [f, setF] = useState({ proDaily: p.proDaily, schoolDaily: p.schoolDaily, proRupees: p.proPricePaise / 100, seatRupees: p.schoolSeatPaise / 100, periodDays: p.periodDays });
  const set = (k) => (ev) => setF((x) => ({ ...x, [k]: ev.target.value }));
  return (
    <Card icon={Users2} title="Plans" hint={`Free: ${data.effective.limits.daily} messages a day (set under Limits). Paid plans are charged through Razorpay, in test mode until you switch it to live.`}>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Pro: messages a day"><input aria-label="Pro messages a day" type="number" value={f.proDaily} onChange={set('proDaily')} className="w-full" /></Field>
        <Field label="Pro: price (₹)"><input aria-label="Pro price in rupees" type="number" step="1" value={f.proRupees} onChange={set('proRupees')} className="w-full" /></Field>
        <Field label="Plan length (days)"><input aria-label="Plan length in days" type="number" value={f.periodDays} onChange={set('periodDays')} className="w-full" /></Field>
        <Field label="School: messages a day per student"><input aria-label="School messages a day" type="number" value={f.schoolDaily} onChange={set('schoolDaily')} className="w-full" /></Field>
        <Field label="School: price per seat (₹)"><input aria-label="School seat price in rupees" type="number" step="1" value={f.seatRupees} onChange={set('seatRupees')} className="w-full" /></Field>
      </div>
      <SaveRow section="plans" onSaved={onSaved} value={() => ({ proDaily: Number(f.proDaily), schoolDaily: Number(f.schoolDaily), proPricePaise: Math.round(Number(f.proRupees) * 100), schoolSeatPaise: Math.round(Number(f.seatRupees) * 100), periodDays: Number(f.periodDays) })} />
    </Card>
  );
}

const TONES = ['neutral', 'friendly', 'formal', 'concise', 'playful', 'encouraging'];
const CATEGORIES = ['general', 'casual', 'professional', 'creative', 'study'];
function Personas({ data, onSaved }) {
  const [list, setList] = useState(data.effective.personas.map((x) => ({ ...x })));
  const set = (i, k) => (ev) => setList((l) => l.map((p, j) => (j === i ? { ...p, [k]: ev.target.value } : p)));
  return (
    <Card icon={Sparkles} title="Built-in personas" hint="Everyone can pick these. Up to 12.">
      {list.map((p, i) => (
        <div key={p.key} className="space-y-2 rounded-lg border border-line p-3">
          <div className="grid gap-2 sm:grid-cols-[4rem_1fr_9rem_9rem_auto]">
            <input aria-label={`Persona ${i + 1} emoji`} value={p.emoji ?? ''} onChange={set(i, 'emoji')} maxLength={8} className="w-full text-center" />
            <input aria-label={`Persona ${i + 1} name`} value={p.name} onChange={set(i, 'name')} maxLength={40} className="w-full" />
            <select aria-label={`Persona ${i + 1} tone`} value={p.tone ?? 'neutral'} onChange={set(i, 'tone')}>{TONES.map((t) => <option key={t}>{t}</option>)}</select>
            <select aria-label={`Persona ${i + 1} category`} value={p.category ?? 'general'} onChange={set(i, 'category')}>{CATEGORIES.map((t) => <option key={t}>{t}</option>)}</select>
            <Button variant="ghost" size="icon-sm" aria-label={`Remove persona ${p.name}`} onClick={() => setList((l) => l.filter((_, j) => j !== i))}><Trash2 aria-hidden className="h-4 w-4" /></Button>
          </div>
          <input aria-label={`Persona ${i + 1} description`} value={p.description ?? ''} onChange={set(i, 'description')} maxLength={120} placeholder="One line about it" className="w-full" />
          <textarea aria-label={`Persona ${i + 1} instructions`} rows={2} value={p.instructions} onChange={set(i, 'instructions')} maxLength={2000} className="w-full" />
        </div>
      ))}
      {list.length < 12 && <Button variant="secondary" size="sm" className="gap-1" onClick={() => setList((l) => [...l, { key: `persona-${Date.now().toString(36)}`, name: 'New persona', emoji: '', tone: 'neutral', category: 'general', description: '', instructions: 'Describe how this persona should answer.' }])}><Plus aria-hidden className="h-4 w-4" />Add a persona</Button>}
      <SaveRow section="personas" onSaved={onSaved} value={() => list.map(({ key, name, emoji, tone, category, description, instructions }) => ({ key, name, emoji, tone, category, description, instructions }))} />
    </Card>
  );
}

function Branding({ data, onSaved }) {
  const b = data.effective.branding;
  const [f, setF] = useState({ appName: b.appName, color: b.color ?? '#E8890C' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const picker = useRef(null);
  async function pickLogo(file) {
    if (!file) return;
    setBusy(true); setErr('');
    try { const up = await uploadImage(file); await saveSection('branding', { logo: up.id }, onSaved); } catch (e) { setErr(e.message); } finally { setBusy(false); }
  }
  return (
    <Card icon={Palette} title="Branding" hint="The app's name, main colour and logo, everywhere and in the website widget. People who chose their own accent colour keep it.">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="App name"><input aria-label="App name" value={f.appName} maxLength={40} onChange={(e) => setF((x) => ({ ...x, appName: e.target.value }))} className="w-full" /></Field>
        <Field label="Main colour"><span className="flex items-center gap-2"><input aria-label="Main colour" type="color" value={f.color} onChange={(e) => setF((x) => ({ ...x, color: e.target.value }))} className="!h-10 !w-14 !p-1" /><code className="text-xs">{f.color}</code></span></Field>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        {b.logoUrl ? <img src={imageUrl(b.logoUrl)} alt="Current logo" className="h-10 w-10 rounded-lg object-cover" /> : <span className="text-sm text-ink-3">Using the Lumen mark.</span>}
        <input ref={picker} type="file" accept="image/*" className="hidden" aria-label="Choose a logo" onChange={(e) => pickLogo(e.target.files?.[0])} />
        <Button variant="secondary" size="sm" loading={busy} onClick={() => picker.current?.click()}>{b.logoUrl ? 'Change logo' : 'Upload a logo'}</Button>
        {b.logoUrl && <Button variant="ghost" size="sm" onClick={() => saveSection('branding', { logo: null }, onSaved)}>Use the Lumen mark</Button>}
        {err && <span role="alert" className="text-xs text-danger">{err}</span>}
      </div>
      <SaveRow section="branding" onSaved={onSaved} value={() => ({ appName: f.appName.trim(), color: f.color })} />
    </Card>
  );
}

function Legal({ data, onSaved }) {
  const e = data.effective;
  const [who, setWho] = useState(e.legal);
  const [slug, setSlug] = useState('privacy');
  const [pages, setPages] = useState(e.pages);
  const [preview, setPreview] = useState(false);
  const pg = pages[slug];
  return (
    <Card icon={Scale} title="Legal pages" hint="Privacy policy and terms, shown at /privacy and /terms and linked at sign-up. These are drafts: have a lawyer check them against India's DPDP Act before launch.">
      {(!e.legal.ownerName || !e.legal.contactEmail) && <p role="note" className="rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-sm text-warning">Add the owner and a contact email: the pages say "contact details coming soon" until you do.</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Owner (person or company)"><input aria-label="Owner name" value={who.ownerName} onChange={(ev) => setWho((x) => ({ ...x, ownerName: ev.target.value }))} className="w-full" /></Field>
        <Field label="Grievance / privacy contact email"><input aria-label="Contact email" type="email" value={who.contactEmail} onChange={(ev) => setWho((x) => ({ ...x, contactEmail: ev.target.value }))} className="w-full" /></Field>
      </div>
      <SaveRow section="legal" onSaved={onSaved} value={() => ({ ownerName: who.ownerName.trim(), contactEmail: who.contactEmail.trim() })} />
      <div className="flex gap-1 border-b border-line">
        {[['privacy', 'Privacy policy'], ['terms', 'Terms of service']].map(([k, l]) => (
          <button key={k} type="button" onClick={() => setSlug(k)} aria-pressed={slug === k} className={cn('h-9 border-b-2 px-3 text-sm', slug === k ? 'border-lumen-500 font-medium' : 'border-transparent text-ink-3')}>{l}</button>
        ))}
        <label className="ml-auto flex items-center gap-2 text-xs text-ink-3">Preview <input type="checkbox" aria-label="Preview page" checked={preview} onChange={(ev) => setPreview(ev.target.checked)} /></label>
      </div>
      <Field label="Title"><input aria-label="Page title" value={pg.title} onChange={(ev) => setPages((x) => ({ ...x, [slug]: { ...x[slug], title: ev.target.value } }))} className="w-full" /></Field>
      {preview
        ? <div className="md max-h-96 overflow-y-auto rounded-lg border border-line p-4 text-sm" dangerouslySetInnerHTML={{ __html: markdownToHtml(pg.body) }} />
        : <Field label="Text (Markdown; {{appName}}, {{ownerName}}, {{contactEmail}}, {{updatedAt}} are filled in)"><textarea aria-label="Page text" rows={14} value={pg.body} onChange={(ev) => setPages((x) => ({ ...x, [slug]: { ...x[slug], body: ev.target.value } }))} className="w-full font-mono text-xs" /></Field>}
      <p className="text-xs text-ink-3">{pg.updatedAt ? `Last changed ${new Date(pg.updatedAt).toLocaleDateString()}` : 'The built-in draft.'}</p>
      <SaveRow section="pages" onSaved={onSaved} value={() => ({ [slug]: { title: pg.title.trim(), body: pg.body.trim() } })} />
    </Card>
  );
}

const EMAILS = [['welcome', 'Welcome'], ['verify', 'Confirm email'], ['reset', 'Password reset'], ['loginAlert', 'Sign-in alert'], ['deletion', 'Account deletion']];
function Emails({ data, onSaved }) {
  const [kind, setKind] = useState('welcome');
  const [all, setAll] = useState(data.effective.emails);
  const t = all[kind];
  return (
    <Card icon={Mail} title="Email templates" hint="Placeholders: {{name}}, {{appName}}, {{link}}; sign-in alerts also {{device}} and {{time}}; deletion {{date}}.">
      <div className="flex flex-wrap gap-1">{EMAILS.map(([k, l]) => <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)} className={cn('h-8 rounded-full border px-3 text-xs', kind === k ? 'border-lumen-500 bg-lumen-500/10 font-medium' : 'border-line text-ink-2')}>{l}</button>)}</div>
      <Field label="Subject"><input aria-label="Email subject" value={t.subject} onChange={(e) => setAll((x) => ({ ...x, [kind]: { ...x[kind], subject: e.target.value } }))} className="w-full" /></Field>
      <Field label="Body (plain text)"><textarea aria-label="Email body" rows={7} value={t.body} onChange={(e) => setAll((x) => ({ ...x, [kind]: { ...x[kind], body: e.target.value } }))} className="w-full" /></Field>
      <SaveRow section="emails" onSaved={onSaved} value={() => ({ [kind]: { subject: t.subject.trim(), body: t.body.trim() } })} />
    </Card>
  );
}

function Moderation({ data, onSaved }) {
  const m = data.effective.moderation;
  const [f, setF] = useState({ words: m.blockedWords.join('\n'), action: m.action, spamPerMinute: m.spamPerMinute, repeatLimit: m.repeatLimit });
  return (
    <Card icon={ShieldBan} title="Group room moderation" hint="For what people write in group rooms (AI replies have their own content filter). Every block raises an alert under Safety.">
      <Field label="Blocked words" hint="One per line, any language. Whole words only."><textarea aria-label="Blocked words" rows={5} value={f.words} onChange={(e) => setF((x) => ({ ...x, words: e.target.value }))} className="w-full" /></Field>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="When one is used"><select aria-label="Blocked word action" value={f.action} onChange={(e) => setF((x) => ({ ...x, action: e.target.value }))} className="w-full"><option value="mask">Hide the word (•••)</option><option value="block">Refuse the message</option></select></Field>
        <Field label="Messages a minute per person"><input aria-label="Messages a minute" type="number" min={2} max={60} value={f.spamPerMinute} onChange={(e) => setF((x) => ({ ...x, spamPerMinute: e.target.value }))} className="w-full" /></Field>
        <Field label="Same message, at most"><input aria-label="Repeat limit" type="number" min={2} max={20} value={f.repeatLimit} onChange={(e) => setF((x) => ({ ...x, repeatLimit: e.target.value }))} className="w-full" /></Field>
      </div>
      <SaveRow section="moderation" onSaved={onSaved} value={() => ({ blockedWords: [...new Set(f.words.split('\n').map((w) => w.trim().toLowerCase()).filter((w) => w.length >= 2))], action: f.action, spamPerMinute: Number(f.spamPerMinute), repeatLimit: Number(f.repeatLimit) })} />
    </Card>
  );
}

export default function AdminRuntime() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [version, setVersion] = useState(0);
  useEffect(() => { api('/api/admin/runtime').then(setData).catch((err) => setError(err.message)); }, []);
  // A reset puts the defaults back into the fields (the cards are drawn again).
  const onSaved = (r, reset) => { setData(r); if (reset) setVersion((v) => v + 1); };
  if (error) return <p role="alert" className="text-sm text-danger">{error}</p>;
  if (!data) return <div className="space-y-3">{[0, 1, 2].map((i) => <div key={i} className="skeleton h-40 rounded-xl" />)}</div>;
  return (
    <div key={version} className="grid gap-4 lg:grid-cols-2">
      <div className="space-y-4"><ModelsAndLimits data={data} onSaved={onSaved} /><Plans data={data} onSaved={onSaved} /><Branding data={data} onSaved={onSaved} /><Moderation data={data} onSaved={onSaved} /></div>
      <div className="space-y-4"><Personas data={data} onSaved={onSaved} /><Legal data={data} onSaved={onSaved} /><Emails data={data} onSaved={onSaved} /></div>
    </div>
  );
}
