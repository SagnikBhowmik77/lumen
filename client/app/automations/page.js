'use client';
import { clockOpts, dateLocale } from '@/lib/format';
import { X as XClose } from 'lucide-react';
// ⚙️ Automations (phase R): scheduled prompts, workflows, agent mode, and connections (Google,
// Notion, MCP servers). ?tab=<name> opens a tab directly. Google / Notion send people back here
// with ?code=&state= and this page finishes the connection while signed in.
import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import FeatureShell from '@/components/FeatureShell';
import { useRouter, useSearchParams } from 'next/navigation';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useSite } from '@/lib/site';
import { Markdown } from '@/lib/markdown';
import { Bot, CalendarClock, Workflow } from 'lucide-react';
import { Button, Splash } from '@/components/ui';
import { RichMarkdown } from '@/components/Rich';
import { ExampleCard, Examples, Panel, PromptChips, StageEmpty, ToolLayout, field, muted, tile } from '@/components/ToolKit';

const card = 'rounded-2xl border border-line bg-surface-2 p-5 shadow-xs';
const input = field;
const select = 'rounded-xl border border-line bg-surface-1 px-3 py-2 text-sm text-ink transition hover:border-line-strong focus:border-lumen-500/60 focus:shadow-ring focus:outline-none';
const empty = 'empty-state';
const small = 'text-xs text-ink-3';
const linkBtn = 'text-sm text-lumen-700 underline disabled:opacity-50 dark:text-lumen-300';
const when = (d) => (d ? new Date(d).toLocaleString(dateLocale(), clockOpts({ timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })) : '—');
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const pad = (n) => String(n).padStart(2, '0');
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });

function describeRepeat(r) {
  if (!r) return 'Only when started';
  const at = `${pad(r.hour)}:${pad(r.minute ?? 0)}`;
  if (r.every === 'day') return `Every day at ${at}`;
  if (r.every === 'weekdays') return `Weekdays at ${at}`;
  return `${(r.days ?? []).map((d) => DAYS[d]).join(', ')} at ${at}`;
}

// The "when" picker shared by scheduled prompts and workflows (times are Indian time).
function RepeatPicker({ value, onChange, idPrefix }) {
  const set = (patch) => onChange({ ...value, ...patch });
  const toggleDay = (d) => set({ days: value.days.includes(d) ? value.days.filter((x) => x !== d) : [...value.days, d].sort() });
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <select aria-label="Repeat" value={value.every} onChange={(e) => set({ every: e.target.value })} className={select}>
        <option value="day">Every day</option><option value="weekdays">Weekdays (Mon–Fri)</option><option value="week">On chosen days</option>
      </select>
      <label htmlFor={`${idPrefix}-time`}>at</label>
      <input id={`${idPrefix}-time`} type="time" required value={`${pad(value.hour)}:${pad(value.minute)}`}
        onChange={(e) => { const [h, m] = e.target.value.split(':').map(Number); if (!Number.isNaN(h)) set({ hour: h, minute: m || 0 }); }} className={select} />
      <span className={small}>Indian time</span>
      {value.every === 'week' && (
        <div role="group" aria-label="Days" className="flex flex-wrap gap-1">
          {DAYS.map((d, i) => (
            <button key={d} type="button" aria-pressed={value.days.includes(i)} onClick={() => toggleDay(i)}
              className={`rounded-full border px-2 py-0.5 text-xs ${value.days.includes(i) ? 'border-lumen-500 bg-lumen-50 text-lumen-700 dark:bg-lumen-700/30 dark:text-lumen-100' : 'border-stone-300 dark:border-stone-700'}`}>{d}</button>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Scheduled prompts

const NEW_SCHEDULE = { title: '', prompt: '', repeat: { every: 'day', days: [], hour: 8, minute: 0 }, withNews: false, news: { language: 'en', topic: '' } };
const SCHEDULE_IDEAS = [
  { title: 'Morning news in Bengali', prompt: 'Summarise today\'s most important news in Bengali in 5 short points, then one line on why each matters.', withNews: true, news: { language: 'bn', topic: '' }, repeat: { every: 'day', days: [], hour: 8, minute: 0 } },
  { title: 'Plan my week', prompt: 'Help me plan the coming week: ask nothing, just give a simple Monday-to-Sunday plan with study, exercise and rest, in a table.', withNews: false, repeat: { every: 'week', days: [0], hour: 19, minute: 0 } },
  { title: 'Cricket update', prompt: 'Give me the latest cricket news in 4 points.', withNews: true, news: { language: 'en', topic: 'cricket' }, repeat: { every: 'day', days: [], hour: 21, minute: 0 } },
];

function SchedulesTab() {
  const [list, setList] = useState(null);
  const [form, setForm] = useState(NEW_SCHEDULE);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const load = useCallback(() => api('/api/automations/schedules').then((r) => setList(r.schedules)).catch((e) => setMsg(e.message)), []);
  useEffect(() => { load(); }, [load]);

  async function save(e) {
    e.preventDefault();
    setBusy('save'); setMsg('');
    try {
      const body = { title: form.title, prompt: form.prompt, repeat: form.repeat, news: form.withNews ? form.news : null };
      const r = await api('/api/automations/schedules', { method: 'POST', body });
      setList((l) => [...(l ?? []), r.schedule]);
      setForm(NEW_SCHEDULE);
      setMsg(`Saved. Next run: ${when(r.schedule.nextRunAt)}.`);
    } catch (err) { setMsg(err.message); } finally { setBusy(''); }
  }
  async function toggle(s) {
    setList((l) => l.map((x) => (x.id === s.id ? { ...x, enabled: !s.enabled } : x)));
    try { const r = await api(`/api/automations/schedules/${s.id}`, { method: 'PATCH', body: { enabled: !s.enabled } }); setList((l) => l.map((x) => (x.id === s.id ? r.schedule : x))); } catch (err) { setMsg(err.message); load(); }
  }
  async function runNow(s) {
    setBusy(s.id); setMsg('');
    try { const r = await api(`/api/automations/schedules/${s.id}/run`, { method: 'POST' }); setList((l) => l.map((x) => (x.id === s.id ? r.schedule : x))); setMsg(r.schedule.lastStatus === 'ok' ? `“${s.title}” ran. Open its chat to read it.` : `“${s.title}”: ${r.schedule.lastStatus}`); } catch (err) { setMsg(err.message); } finally { setBusy(''); }
  }
  async function remove(s) {
    if (!window.confirm(`Delete “${s.title}”? Its chat stays.`)) return;
    try { await api(`/api/automations/schedules/${s.id}`, { method: 'DELETE' }); setList((l) => l.filter((x) => x.id !== s.id)); } catch (err) { setMsg(err.message); }
  }

  const applyIdea = (idea) => setForm({ ...NEW_SCHEDULE, ...idea });
  const controls = (
    <Panel as="form" onSubmit={save} aria-label="New scheduled prompt" title="New scheduled prompt" Icon={CalendarClock}
      action={(
        <select aria-label="Start from an idea" value="" onChange={(e) => { const idea = SCHEDULE_IDEAS[Number(e.target.value)]; if (idea) applyIdea(idea); }} className={`${select} h-8 py-0 text-xs`}>
          <option value="">Ideas…</option>
          {SCHEDULE_IDEAS.map((i, n) => <option key={i.title} value={n}>{i.title}</option>)}
        </select>
      )}>
      <div className="space-y-4">
        <input aria-label="Name" required maxLength={80} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Name, e.g. Morning news" className={field} />
        <textarea aria-label="Prompt" required minLength={3} maxLength={2000} rows={5} value={form.prompt} onChange={(e) => setForm({ ...form, prompt: e.target.value })} placeholder="What should Lumen do each time?" className={field} />
        <RepeatPicker idPrefix="sched" value={form.repeat} onChange={(repeat) => setForm({ ...form, repeat })} />
        <div className="space-y-2 text-sm">
          <label className="flex items-center gap-2 text-ink-2"><input type="checkbox" className="accent-lumen-500" checked={form.withNews} onChange={(e) => setForm({ ...form, withNews: e.target.checked })} />Include today’s headlines (Google News, India)</label>
          {form.withNews && (
            <div className="grid grid-cols-2 gap-2">
              <select aria-label="News language" value={form.news.language} onChange={(e) => setForm({ ...form, news: { ...form.news, language: e.target.value } })} className={field}>
                <option value="en">English</option><option value="bn">বাংলা</option><option value="hi">हिन्दी</option>
              </select>
              <input aria-label="News topic" maxLength={60} value={form.news.topic} onChange={(e) => setForm({ ...form, news: { ...form.news, topic: e.target.value } })} placeholder="Topic (optional)" className={field} />
            </div>
          )}
        </div>
        <Button type="submit" size="lg" className="w-full" disabled={busy === 'save'}>{busy === 'save' ? 'Saving…' : 'Save schedule'}</Button>
        <p className={muted}>Each run is sent in its own chat, uses one message of your daily limit, and you get a notification.</p>
      </div>
    </Panel>
  );
  return (
    <ToolLayout controls={controls}>
      {msg && <p role="status" className="text-sm text-ink-2">{msg}</p>}
      {list === null ? <p className={small}>Loading…</p> : list.length === 0 ? (
        <StageEmpty Icon={CalendarClock} title="No scheduled prompts yet." body="Lumen runs a prompt for you every day, on weekdays or on the days you pick, and each answer arrives in its own chat with a notification." />
      ) : (
        <ul className="space-y-2">
          {list.map((s) => (
            <li key={s.id} className={tile} aria-label={s.title}>
              <div className="flex flex-wrap items-start gap-2">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{s.title} {s.news && <span className="ml-1 rounded bg-stone-100 px-1.5 text-xs dark:bg-stone-800">📰 {s.news.language}{s.news.topic ? ` · ${s.news.topic}` : ''}</span>}</p>
                  <p className="line-clamp-2 text-sm text-stone-600 dark:text-stone-400">{s.prompt}</p>
                  <p className={small}>{describeRepeat(s.repeat)} · {s.enabled ? `next ${when(s.nextRunAt)}` : 'paused'}
                    {s.lastRunAt && <> · last {when(s.lastRunAt)}: {s.lastStatus}</>}
                    {s.chatId && <> · <Link className="underline" href={`/?chat=${s.chatId}`}>open chat</Link></>}</p>
                </div>
                <label className="flex items-center gap-1 text-sm"><input type="checkbox" checked={s.enabled} onChange={() => toggle(s)} aria-label={`${s.title} on`} />On</label>
                <button type="button" className={linkBtn} disabled={busy === s.id} onClick={() => runNow(s)}>{busy === s.id ? 'Running…' : 'Run now'}</button>
                <button type="button" className="text-sm text-red-600 underline" onClick={() => remove(s)} aria-label={`Delete ${s.title}`}>Delete</button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {list !== null && (
        <Examples title="Ideas to schedule" note="“Use this” fills the form; nothing is saved until you press Save.">
          <div className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(240px,1fr))]">
            {SCHEDULE_IDEAS.map((i) => (
              <ExampleCard key={i.title} className="flex flex-col gap-2">
                <p className="font-medium text-ink">{i.title}</p>
                <p className="line-clamp-3 text-ink-2">{i.prompt}</p>
                <p className="mt-auto flex items-center justify-between gap-2 text-xs text-ink-3">{describeRepeat(i.repeat)}
                  <Button size="xs" variant="outline" onClick={() => applyIdea(i)}>Use this</Button></p>
              </ExampleCard>
            ))}
          </div>
        </Examples>
      )}
    </ToolLayout>
  );
}

// ---------------------------------------------------------------------------------------------
// Workflows

const STEP_LABELS = {
  from_chat: '💬 Start from a chat', from_document: '📄 Start from a file', from_url: '🔗 Start from a web page', from_text: '✏️ Start from text',
  summarize: '📝 Summarise', translate: '🌐 Translate', rewrite: '🖊 Rewrite', extract_actions: '✅ Pull out action items',
  make_notes: '📒 Make study notes', make_flashcards: '🃏 Make flashcards', make_quiz: '❓ Make a quiz',
  save_to_knowledge: '📚 Save to knowledge base', notify: '🔔 Notify me', send_webhook: '📣 Post to Discord / Slack', gmail_draft: '✉️ Save as a Gmail draft',
};
const SOURCES = ['from_chat', 'from_document', 'from_url', 'from_text'];
const ACTIONS = Object.keys(STEP_LABELS).filter((k) => !SOURCES.includes(k));
const LANGS = ['English', 'Bengali', 'Hindi', 'Tamil', 'Telugu', 'Marathi', 'Gujarati', 'Kannada', 'Malayalam', 'Punjabi', 'Odia', 'Urdu', 'Spanish', 'French', 'German', 'Japanese'];
const TEMPLATES = [
  { name: 'File → summary → quiz → Discord', steps: [{ type: 'from_document', config: {} }, { type: 'summarize', config: { points: 6 } }, { type: 'make_quiz', config: { count: 5 } }, { type: 'send_webhook', config: {} }] },
  { name: 'Web page → Bengali summary → knowledge base', steps: [{ type: 'from_url', config: { url: '' } }, { type: 'summarize', config: { points: 6 } }, { type: 'translate', config: { language: 'Bengali' } }, { type: 'save_to_knowledge', config: {} }] },
  { name: 'Meeting chat → action items → Gmail draft', steps: [{ type: 'from_chat', config: {} }, { type: 'extract_actions', config: {} }, { type: 'gmail_draft', config: { to: '', subject: 'Action items' } }] },
];
const NEW_WORKFLOW = { id: null, name: '', steps: [{ type: 'from_text', config: { text: '' } }, { type: 'summarize', config: { points: 6 } }], repeatOn: false, repeat: { every: 'day', days: [], hour: 7, minute: 0 } };

function StepConfig({ step, onChange, sources, n }) {
  const c = step.config ?? {};
  const set = (patch) => onChange({ ...step, config: { ...c, ...patch } });
  const lbl = (what) => `Step ${n + 1} ${what}`;
  switch (step.type) {
    case 'from_chat': return (
      <select aria-label={lbl('chat')} required value={c.chatId ?? ''} onChange={(e) => set({ chatId: e.target.value })} className={input}>
        <option value="">Pick a chat…</option>{sources.chats.map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}
      </select>);
    case 'from_document': return (
      <select aria-label={lbl('file')} required value={c.documentId ?? ''} onChange={(e) => set({ documentId: e.target.value })} className={input}>
        <option value="">{sources.documents.length ? 'Pick a file…' : 'Upload a file in a chat first'}</option>{sources.documents.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
      </select>);
    case 'from_url': return <input aria-label={lbl('address')} required type="url" maxLength={2000} value={c.url ?? ''} onChange={(e) => set({ url: e.target.value })} placeholder="https://…" className={input} />;
    case 'from_text': return <textarea aria-label={lbl('text')} required rows={3} maxLength={30000} value={c.text ?? ''} onChange={(e) => set({ text: e.target.value })} placeholder="Paste the text to start from" className={input} />;
    case 'summarize': return <label className="text-sm">Points <input aria-label={lbl('points')} type="number" min={3} max={12} value={c.points ?? 6} onChange={(e) => set({ points: Number(e.target.value) })} className={`${select} w-20`} /></label>;
    case 'translate': return (
      <select aria-label={lbl('language')} required value={c.language ?? ''} onChange={(e) => set({ language: e.target.value })} className={select}>
        <option value="">Into…</option>{LANGS.map((l) => <option key={l}>{l}</option>)}
      </select>);
    case 'rewrite': return <input aria-label={lbl('instruction')} required maxLength={500} value={c.instruction ?? ''} onChange={(e) => set({ instruction: e.target.value })} placeholder="e.g. Make it a friendly WhatsApp message" className={input} />;
    case 'make_flashcards': case 'make_quiz': return <label className="text-sm">How many <input aria-label={lbl('count')} type="number" min={3} max={step.type === 'make_quiz' ? 15 : 30} value={c.count ?? (step.type === 'make_quiz' ? 5 : 10)} onChange={(e) => set({ count: Number(e.target.value) })} className={`${select} w-20`} /></label>;
    case 'save_to_knowledge': return <input aria-label={lbl('title')} maxLength={118} value={c.title ?? ''} onChange={(e) => set({ title: e.target.value })} placeholder="Title (optional: the workflow's name)" className={input} />;
    case 'send_webhook': return (
      <select aria-label={lbl('webhook')} required value={c.webhookId ?? ''} onChange={(e) => set({ webhookId: e.target.value })} className={input}>
        <option value="">{sources.webhooks.length ? 'Pick a webhook…' : 'Add one in Settings → Developers first'}</option>{sources.webhooks.map((x) => <option key={x.id} value={x.id}>{x.name} ({x.hint})</option>)}
      </select>);
    case 'gmail_draft': return (
      <div className="flex flex-wrap gap-2">
        <input aria-label={lbl('to')} type="email" maxLength={254} value={c.to ?? ''} onChange={(e) => set({ to: e.target.value })} placeholder="To (optional)" className={`${input} min-w-0 flex-1`} />
        <input aria-label={lbl('subject')} maxLength={200} value={c.subject ?? ''} onChange={(e) => set({ subject: e.target.value })} placeholder="Subject" className={`${input} min-w-0 flex-1`} />
      </div>);
    default: return null;
  }
}

const STATUS_ICON = { waiting: '⏳', queued: '⏳', running: '🔄', done: '✅', failed: '❌', skipped: '⏭', planning: '🧭', writing: '✍️', stopped: '⏹' };

function RunView({ run }) {
  return (
    <div className="space-y-1" aria-label={`Run of ${run.name}`}>
      <p className="text-sm font-medium">{STATUS_ICON[run.status]} {run.name} <span className={small}>· {when(run.createdAt)} · {run.status}</span></p>
      <ol className="space-y-1 pl-1">
        {run.steps.map((s, i) => (
          <li key={i} className="text-sm">
            <span aria-label={s.status}>{STATUS_ICON[s.status]}</span> {STEP_LABELS[s.type]}
            {s.link && <> · <Link className="text-lumen-700 underline dark:text-lumen-300" href={s.link} target={s.link.startsWith('http') ? '_blank' : undefined}>open</Link></>}
            {s.error && <p className="ml-6 text-xs text-red-600">{s.error}</p>}
            {s.output && s.status === 'done' && <details className="ml-6"><summary className={`${small} cursor-pointer`}>Result</summary><div className="text-sm"><Markdown text={s.output} /></div></details>}
          </li>
        ))}
      </ol>
    </div>
  );
}

function WorkflowsTab() {
  const [list, setList] = useState(null);
  const [runs, setRuns] = useState([]);
  const [form, setForm] = useState(null);
  const [sources, setSources] = useState({ chats: [], documents: [], webhooks: [] });
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  const load = useCallback(() => {
    api('/api/automations/workflows').then((r) => setList(r.workflows)).catch((e) => setMsg(e.message));
    api('/api/automations/runs').then((r) => setRuns(r.runs)).catch(() => {});
  }, []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!form || sources.loaded) return;
    Promise.all([
      api('/api/chats').then((r) => r.chats).catch(() => []),
      api('/api/documents').then((r) => r.documents.filter((d) => d.status === 'ready')).catch(() => []),
      api('/api/developer/webhooks').then((r) => r.webhooks).catch(() => []),
    ]).then(([chats, documents, webhooks]) => setSources({ chats, documents, webhooks, loaded: true }));
  }, [form, sources.loaded]);

  const setStep = (i, step) => setForm((f) => ({ ...f, steps: f.steps.map((s, j) => (j === i ? step : s)) }));
  const move = (i, d) => setForm((f) => { const steps = [...f.steps]; [steps[i], steps[i + d]] = [steps[i + d], steps[i]]; return { ...f, steps }; });

  async function save(e) {
    e.preventDefault();
    setBusy('save'); setMsg('');
    try {
      const body = { name: form.name, steps: form.steps.map(({ type, config }) => ({ type, config: Object.fromEntries(Object.entries(config ?? {}).filter(([, v]) => v !== '' && v !== undefined)) })), repeat: form.repeatOn ? form.repeat : null };
      const r = await api(form.id ? `/api/automations/workflows/${form.id}` : '/api/automations/workflows', { method: form.id ? 'PUT' : 'POST', body });
      setList((l) => [r.workflow, ...(l ?? []).filter((x) => x.id !== r.workflow.id)]);
      setForm(null);
      setMsg(`Saved “${r.workflow.name}”.${r.workflow.nextRunAt ? ` Next run: ${when(r.workflow.nextRunAt)}.` : ''}`);
    } catch (err) { setMsg(err.message); } finally { setBusy(''); }
  }
  async function run(w) {
    setBusy(w.id); setMsg('');
    try {
      let r = (await api(`/api/automations/workflows/${w.id}/run`, { method: 'POST' })).run;
      setRuns((l) => [r, ...l]);
      for (let i = 0; i < 200 && live.current && !['done', 'failed'].includes(r.status); i++) {
        await sleep(1500);
        r = (await api(`/api/automations/runs/${r.id}`)).run;
        const latest = r;
        setRuns((l) => l.map((x) => (x.id === latest.id ? latest : x)));
      }
    } catch (err) { setMsg(err.message); } finally { setBusy(''); }
  }
  async function remove(w) {
    if (!window.confirm(`Delete the workflow “${w.name}”?`)) return;
    try { await api(`/api/automations/workflows/${w.id}`, { method: 'DELETE' }); setList((l) => l.filter((x) => x.id !== w.id)); } catch (err) { setMsg(err.message); }
  }
  const edit = (w) => setForm({ id: w.id, name: w.name, steps: w.steps, repeatOn: Boolean(w.repeat), repeat: w.repeat ?? NEW_WORKFLOW.repeat });

  const applyTemplate = (tpl) => setForm({ ...NEW_WORKFLOW, name: tpl.name, steps: tpl.steps });
  const controls = !form ? (
    <Panel title="Chain steps into a workflow" Icon={Workflow}>
      <div className="space-y-4">
        <p className="text-sm text-ink-2">Start from a chat, a file, a web page or text, then summarise, translate, make notes or a quiz, and send the result where you want it.</p>
        <Button size="lg" className="w-full" onClick={() => setForm(NEW_WORKFLOW)}>＋ New workflow</Button>
        <select aria-label="Start from a template" value="" onChange={(e) => { const tpl = TEMPLATES[Number(e.target.value)]; if (tpl) applyTemplate(tpl); }} className={field}>
          <option value="">Or start from a template…</option>
          {TEMPLATES.map((tpl, n) => <option key={tpl.name} value={n}>{tpl.name}</option>)}
        </select>
        <p className={muted}>Each AI step uses the AI like a message would. Up to 20 runs a day.</p>
      </div>
    </Panel>
  ) : (
        <form onSubmit={save} className={`${card} space-y-3`} aria-label="Workflow editor">
          <input aria-label="Workflow name" required maxLength={80} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Workflow name" className={input} />
          <ol className="space-y-2">
            {form.steps.map((s, i) => (
              <li key={i} className="rounded-lg border border-stone-200 p-2 dark:border-stone-800">
                <div className="mb-1 flex items-center gap-2">
                  <span className="text-xs text-stone-500">{i + 1}.</span>
                  <select aria-label={`Step ${i + 1}`} value={s.type} onChange={(e) => setStep(i, { type: e.target.value, config: {} })} className={`${select} min-w-0 flex-1`}>
                    {(i === 0 ? SOURCES : ACTIONS).map((k) => <option key={k} value={k}>{STEP_LABELS[k]}</option>)}
                  </select>
                  {i > 1 && <button type="button" aria-label={`Move step ${i + 1} up`} onClick={() => move(i, -1)} className="px-1">↑</button>}
                  {i > 0 && i < form.steps.length - 1 && <button type="button" aria-label={`Move step ${i + 1} down`} onClick={() => move(i, 1)} className="px-1">↓</button>}
                  {i > 0 && form.steps.length > 2 && <button type="button" aria-label={`Remove step ${i + 1}`} onClick={() => setForm({ ...form, steps: form.steps.filter((_, j) => j !== i) })} className="px-1 text-red-600"><XClose aria-hidden className="h-4 w-4" /></button>}
                </div>
                <StepConfig step={s} n={i} sources={sources} onChange={(step) => setStep(i, step)} />
              </li>
            ))}
          </ol>
          {form.steps.length < 8 && <button type="button" className={linkBtn} onClick={() => setForm({ ...form, steps: [...form.steps, { type: 'notify', config: {} }] })}>＋ Add a step</button>}
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.repeatOn} onChange={(e) => setForm({ ...form, repeatOn: e.target.checked })} />Run it on a schedule too</label>
          {form.repeatOn && <RepeatPicker idPrefix="wf" value={form.repeat} onChange={(repeat) => setForm({ ...form, repeat })} />}
          <div className="flex gap-2">
            <Button type="submit" disabled={busy === 'save'}>{busy === 'save' ? 'Saving…' : 'Save workflow'}</Button>
            <Button type="button" variant="outline" onClick={() => setForm(null)}>Cancel</Button>
          </div>
          <p className={small}>Each AI step uses the AI like a message would. Up to 20 runs a day.</p>
        </form>
  );
  return (
    <ToolLayout controls={controls}>
      {msg && <p role="status" className="text-sm text-ink-2">{msg}</p>}
      {list === null ? <p className={small}>Loading…</p> : list.length === 0 ? (
        <StageEmpty Icon={Workflow} title="No workflows yet." body="Chain steps like “a PDF → a summary → a quiz → a Discord post”, then run it with one click or on a schedule." />
      ) : (
        <ul className="space-y-2">
          {list.map((w) => (
            <li key={w.id} className={tile} aria-label={w.name}>
              <div className="flex flex-wrap items-center gap-2">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{w.name}</p>
                  <p className={small}>{w.steps.map((s) => STEP_LABELS[s.type]).join(' → ')}</p>
                  <p className={small}>{describeRepeat(w.repeat)}{w.nextRunAt && <> · next {when(w.nextRunAt)}</>}</p>
                </div>
                <Button onClick={() => run(w)} disabled={busy === w.id}>{busy === w.id ? 'Running…' : '▶ Run'}</Button>
                <button type="button" className={linkBtn} onClick={() => edit(w)}>Edit</button>
                <button type="button" className="text-sm text-red-600 underline" onClick={() => remove(w)} aria-label={`Delete ${w.name}`}>Delete</button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {runs.length > 0 && (
        <section className={`${card} space-y-3`} aria-label="Recent runs">
          <h2 className="font-semibold">Recent runs</h2>
          {runs.slice(0, 10).map((r) => <RunView key={r.id} run={r} />)}
        </section>
      )}
      {list !== null && !form && (
        <Examples title="Workflow templates" note="“Use this” opens it in the editor; you choose the chat, file or page.">
          <div className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(260px,1fr))]">
            {TEMPLATES.map((tpl) => (
              <ExampleCard key={tpl.name} className="flex flex-col gap-2">
                <p className="font-medium text-ink">{tpl.name}</p>
                <ol className="space-y-1 text-ink-2">{tpl.steps.map((s, i) => <li key={i}>{i + 1}. {STEP_LABELS[s.type]}</li>)}</ol>
                <Button size="xs" variant="outline" className="mt-auto self-end" onClick={() => applyTemplate(tpl)}>Use this</Button>
              </ExampleCard>
            ))}
          </div>
        </Examples>
      )}
    </ToolLayout>
  );
}

// ---------------------------------------------------------------------------------------------
// Agent mode

const AGENT_IDEAS = [
  'Compare the iPhone 16 and Pixel 9 prices in India and tell me which is better value',
  'What is in the news about ISRO today, and give me 3 facts about its history',
  'I earn ₹45,000 a month. Work out 20% savings for a year and how long to save ₹2 lakh',
];
const RUNNING = ['planning', 'running', 'writing'];
const AGENT_STATUS = { planning: '🧭 Making a plan…', running: '🔄 Working through the steps…', writing: '✍️ Writing the answer…', done: '✅ Done', failed: '❌ Failed', stopped: '⏹ Stopped' };

function AgentTab() {
  const [goal, setGoal] = useState('');
  const [run, setRun] = useState(null);
  const [history, setHistory] = useState([]);
  const [tools, setTools] = useState([]);
  const [msg, setMsg] = useState('');
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  useEffect(() => {
    api('/api/agent/runs').then((r) => setHistory(r.runs)).catch(() => {});
    api('/api/agent/tools').then((r) => setTools(r.tools)).catch(() => {});
  }, []);
  const active = run && RUNNING.includes(run.status);

  async function follow(r) {
    setRun(r);
    let cur = r;
    for (let i = 0; i < 300 && live.current && RUNNING.includes(cur.status); i++) {
      await sleep(1200);
      cur = (await api(`/api/agent/runs/${cur.id}`)).run;
      setRun(cur);
    }
    setHistory((h) => [cur, ...h.filter((x) => x.id !== cur.id)]);
  }
  async function start(e) {
    e.preventDefault();
    setMsg('');
    try { await follow((await api('/api/agent/runs', { method: 'POST', body: { goal } })).run); } catch (err) { setMsg(err.message); }
  }
  async function stop() {
    try { setRun((await api(`/api/agent/runs/${run.id}/stop`, { method: 'POST' })).run); } catch (err) { setMsg(err.message); }
  }
  async function saveChat() {
    try { const r = await api(`/api/agent/runs/${run.id}/save`, { method: 'POST' }); setRun({ ...run, chatId: r.chatId }); } catch (err) { setMsg(err.message); }
  }
  const earlier = history.filter((h) => h.id !== run?.id);

  const controls = (
    <Panel as="form" onSubmit={start}>
      <div className="space-y-4">
        <label htmlFor="agent-goal" className="flex items-center gap-2.5 text-[0.95rem] font-semibold text-ink">🤖 Give Lumen a bigger task</label>
        <textarea id="agent-goal" required minLength={5} maxLength={2000} rows={6} value={goal} onChange={(e) => setGoal(e.target.value)} placeholder="It plans the steps, searches, reads and calculates, then writes one answer with sources." className={field} />
        <PromptChips label="Try one" prompts={AGENT_IDEAS} onPick={setGoal} />
        <Button type="submit" size="lg" className="w-full" disabled={active}>Start</Button>
        <p className={muted}>Uses one message of your daily limit. Tools: {tools.map((t) => (t.kind === 'mcp' ? t.id.split('.').at(-1) : t.id)).join(', ') || '…'}</p>
      </div>
    </Panel>
  );
  return (
    <ToolLayout controls={controls}>
      {msg && <p role="status" className="text-sm text-ink-2">{msg}</p>}
      {!run && (
        <StageEmpty Icon={Bot} title="The plan and the answer will appear here" body="You see each step as it happens: what Lumen searched, read or worked out, and then one answer that names its sources." />
      )}
      {run && (
        <section className={`${card} space-y-2`} aria-label="Agent task" aria-live="polite">
          <div className="flex items-center gap-2">
            <p className="min-w-0 flex-1 text-sm font-medium">{AGENT_STATUS[run.status]}</p>
            {RUNNING.includes(run.status) && <Button variant="outline" onClick={stop}>⏹ Stop</Button>}
            {run.status === 'done' && (run.chatId ? <Link className={linkBtn} href={`/?chat=${run.chatId}`}>Open the chat</Link> : <Button variant="outline" onClick={saveChat}>💬 Save as a chat</Button>)}
          </div>
          <p className={small}>{run.goal}</p>
          {run.steps.length > 0 && (
            <ol className="space-y-1">
              {run.steps.map((s, i) => (
                <li key={i} className="text-sm">
                  <span aria-label={s.status}>{STATUS_ICON[s.status]}</span> [{i + 1}] {s.title} <code className="text-xs text-stone-500">{s.tool.startsWith('mcp.') ? `MCP: ${s.tool.split('.').at(-1)}` : s.tool}</code>
                  {s.error && <p className="ml-6 text-xs text-red-600">{s.error}</p>}
                  {s.output && <details className="ml-6"><summary className={`${small} cursor-pointer`}>What it found</summary><pre className="whitespace-pre-wrap text-xs">{s.output}</pre></details>}
                </li>
              ))}
            </ol>
          )}
          {run.answer && <div className="border-t border-stone-200 pt-2 text-sm dark:border-stone-800"><RichMarkdown text={run.answer} /></div>}
          {run.error && <p className="text-sm text-red-600">{run.error}</p>}
        </section>
      )}
      {earlier.length > 0 && (
        <section className={card} aria-label="Earlier tasks">
          <h2 className="mb-1 font-semibold">Earlier tasks</h2>
          <ul className="space-y-1">
            {earlier.slice(0, 10).map((h) => (
              <li key={h.id} className="text-sm"><button type="button" className="text-left underline" onClick={() => setRun(h)}>{STATUS_ICON[h.status] ?? '•'} {h.goal.slice(0, 90)}</button> <span className={small}>· {when(h.createdAt)}</span></li>
            ))}
          </ul>
        </section>
      )}
    </ToolLayout>
  );
}

// ---------------------------------------------------------------------------------------------
// Connections

function ProviderCard({ id, name, about, state, onChange, setMsg }) {
  const [items, setItems] = useState(null);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState('');
  async function connect() {
    try { window.location.href = (await api(`/api/integrations/${id}/start`)).url; } catch (err) { setMsg(err.message); }
  }
  async function disconnect() {
    if (!window.confirm(`Disconnect ${name}? Lumen forgets its access.`)) return;
    try { await api(`/api/integrations/${id}`, { method: 'DELETE' }); onChange(); setItems(null); } catch (err) { setMsg(err.message); }
  }
  async function browse(e) {
    e?.preventDefault();
    setBusy('list');
    try { const r = await api(`${id === 'google' ? '/api/integrations/google/drive' : '/api/integrations/notion/pages'}?${new URLSearchParams({ q })}`); setItems(r.files ?? r.pages); } catch (err) { setMsg(err.message); } finally { setBusy(''); }
  }
  async function importItem(item) {
    setBusy(item.id);
    try { const r = await api('/api/integrations/import', { method: 'POST', body: { provider: id, id: item.id } }); setMsg(`Imported “${r.item.title}” into your knowledge base.`); } catch (err) { setMsg(err.message); } finally { setBusy(''); }
  }
  return (
    <div className={card} aria-label={name}>
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-0 flex-1">
          <p className="font-medium">{name} {state?.connected && <span className="text-xs text-green-700 dark:text-green-400">● connected{state.account ? ` as ${state.account}` : ''}</span>}</p>
          <p className={small}>{about}</p>
        </div>
        {!state ? null : !state.configured ? <span className={small}>Not set up on this server yet</span>
          : state.connected ? <button type="button" className="text-sm text-red-600 underline" onClick={disconnect}>Disconnect</button>
            : <Button onClick={connect}>Connect</Button>}
      </div>
      {state?.connected && (
        <div className="mt-2 space-y-2">
          <form onSubmit={browse} className="flex gap-2">
            <input aria-label={`Search ${name}`} value={q} onChange={(e) => setQ(e.target.value)} maxLength={100} placeholder={id === 'google' ? 'Search Drive files' : 'Search Notion pages'} className={`${input} min-w-0 flex-1`} />
            <Button type="submit" variant="outline" disabled={busy === 'list'}>{busy === 'list' ? '…' : 'Find'}</Button>
          </form>
          {items && (items.length === 0 ? <p className={small}>Nothing found.</p> : (
            <ul className="divide-y divide-stone-100 text-sm dark:divide-stone-800">
              {items.map((it) => (
                <li key={it.id} className="flex items-center gap-2 py-1">
                  <span className="min-w-0 flex-1 truncate">{it.name}</span>
                  <button type="button" className={linkBtn} disabled={busy === it.id} onClick={() => importItem(it)}>{busy === it.id ? 'Importing…' : 'Import to knowledge'}</button>
                </li>
              ))}
            </ul>
          ))}
        </div>
      )}
    </div>
  );
}

function McpSection({ setMsg }) {
  const [servers, setServers] = useState(null);
  const [form, setForm] = useState({ name: '', url: '', token: '' });
  const [probe, setProbe] = useState(null);
  const [busy, setBusy] = useState('');
  const load = useCallback(() => api('/api/mcp').then((r) => setServers(r.servers)).catch((e) => setMsg(e.message)), [setMsg]);
  useEffect(() => { load(); }, [load]);
  async function test() {
    setBusy('probe'); setProbe(null);
    try { setProbe(await api('/api/mcp/probe', { method: 'POST', body: form })); } catch (err) { setMsg(err.message); } finally { setBusy(''); }
  }
  async function add(e) {
    e.preventDefault();
    setBusy('add');
    try { const r = await api('/api/mcp', { method: 'POST', body: form }); setServers((l) => [...(l ?? []), r.server]); setForm({ name: '', url: '', token: '' }); setProbe(null); setMsg(`Added ${r.server.name}: agent mode can now use its ${r.server.tools.length} tool(s).`); } catch (err) { setMsg(err.message); } finally { setBusy(''); }
  }
  async function toggle(s) {
    setServers((l) => l.map((x) => (x.id === s.id ? { ...x, enabled: !s.enabled } : x)));
    try { await api(`/api/mcp/${s.id}`, { method: 'PATCH', body: { enabled: !s.enabled } }); } catch (err) { setMsg(err.message); load(); }
  }
  async function refresh(s) {
    setBusy(s.id);
    try { const r = await api(`/api/mcp/${s.id}/refresh`, { method: 'POST' }); setServers((l) => l.map((x) => (x.id === s.id ? r.server : x))); } catch (err) { setMsg(err.message); } finally { setBusy(''); }
  }
  async function remove(s) {
    if (!window.confirm(`Remove ${s.name}?`)) return;
    try { await api(`/api/mcp/${s.id}`, { method: 'DELETE' }); setServers((l) => l.filter((x) => x.id !== s.id)); } catch (err) { setMsg(err.message); }
  }
  return (
    <section className={`${card} space-y-3`} aria-label="MCP servers">
      <div>
        <h2 className="font-semibold">🔌 MCP servers <span className="text-xs font-normal text-stone-500">for power users</span></h2>
        <p className={small}>Add a remote MCP server (Streamable HTTP) and agent mode can use its tools. Try the free DeepWiki server: https://mcp.deepwiki.com/mcp</p>
      </div>
      <form onSubmit={add} className="space-y-2">
        <div className="flex flex-wrap gap-2">
          <input aria-label="Server address" required type="url" maxLength={500} value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} placeholder="https://…/mcp" className={`${input} min-w-0 flex-[2]`} />
          <input aria-label="Server name" maxLength={60} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Name (optional)" className={`${input} min-w-0 flex-1`} />
        </div>
        <input aria-label="Access token" type="password" autoComplete="off" maxLength={2000} value={form.token} onChange={(e) => setForm({ ...form, token: e.target.value })} placeholder="Access token, if the server needs one (stored encrypted)" className={input} />
        <div className="flex gap-2">
          <Button type="button" variant="outline" onClick={test} disabled={!form.url || busy === 'probe'}>{busy === 'probe' ? 'Testing…' : 'Test'}</Button>
          <Button type="submit" disabled={busy === 'add'}>{busy === 'add' ? 'Adding…' : 'Add server'}</Button>
        </div>
        {probe && <p role="status" className="text-sm">✅ {probe.name || 'Server'} answered{probe.protocol && ` (MCP ${probe.protocol})`}: {probe.tools.map((t) => t.name).join(', ') || 'no tools'}</p>}
      </form>
      {servers?.length > 0 && (
        <ul className="space-y-2">
          {servers.map((s) => (
            <li key={s.id} className="rounded-lg border border-stone-200 p-2 dark:border-stone-800" aria-label={s.name}>
              <div className="flex flex-wrap items-center gap-2">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">{s.name} {s.hasToken && <span title="Has a token">🔑</span>}</p>
                  <p className={`${small} truncate`}>{s.url} · {s.lastStatus}</p>
                </div>
                <label className="flex items-center gap-1 text-sm"><input type="checkbox" checked={s.enabled} onChange={() => toggle(s)} aria-label={`${s.name} on`} />On</label>
                <button type="button" className={linkBtn} onClick={() => refresh(s)} disabled={busy === s.id}>{busy === s.id ? '…' : 'Refresh'}</button>
                <button type="button" className="text-sm text-red-600 underline" onClick={() => remove(s)} aria-label={`Remove ${s.name}`}>Remove</button>
              </div>
              <p className={`${small} mt-1`}>Tools: {s.tools.map((t) => t.name).join(', ') || 'none'}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function ConnectionsTab({ mcpOn, integrationsOn }) {
  const params = useSearchParams();
  const router = useRouter();
  const [state, setState] = useState(null);
  const [msg, setMsg] = useState('');
  const finishing = useRef(false);
  const load = useCallback(() => api('/api/integrations').then(setState).catch((e) => setMsg(e.message)), []);
  useEffect(() => { if (integrationsOn) load(); }, [load, integrationsOn]);
  // Back from Google / Notion: finish here, while signed in, then clean the address bar.
  useEffect(() => {
    const provider = params.get('provider');
    if (!integrationsOn || !['google', 'notion'].includes(provider) || finishing.current) return;
    finishing.current = true;
    const code = params.get('code');
    const error = params.get('error');
    (async () => {
      if (error) setMsg(error === 'access_denied' ? 'You did not give permission, so nothing was connected.' : `Could not connect: ${error}`);
      else if (code) {
        try { const r = await api(`/api/integrations/${provider}/finish`, { method: 'POST', body: { code, state: params.get('state') ?? '' } }); setMsg(`Connected ${provider === 'google' ? 'Google' : 'Notion'}${r.account ? ` (${r.account})` : ''}.`); load(); } catch (err) { setMsg(err.message); }
      }
      router.replace('/automations?tab=connections');
    })();
  }, [params, router, load, integrationsOn]);

  return (
    <div aria-label="Connections" className="space-y-3">
      {msg && <p role="status" className="text-sm">{msg}</p>}
      {integrationsOn && (
        <>
          <ProviderCard id="google" name="Google" state={state?.google} onChange={load} setMsg={setMsg}
            about="Add events from replies to Google Calendar, save replies as Gmail drafts (Lumen never sends email), import Drive files." />
          <ProviderCard id="notion" name="Notion" state={state?.notion} onChange={load} setMsg={setMsg}
            about="Import the Notion pages you share with Lumen into your knowledge base." />
        </>
      )}
      {mcpOn && <McpSection setMsg={setMsg} />}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------

const TABS = [['scheduled', '⏰ Scheduled', 'scheduled_prompts'], ['workflows', '⚙️ Workflows', 'workflows'], ['agent', '🤖 Agent', 'agent_mode'], ['connections', '🔌 Connections', null]];

function AutomationsPage() {
  const { user } = useAuth();
  const { feature } = useSite();
  const router = useRouter();
  const params = useSearchParams();
  const mcpOn = feature('mcp');
  const integrationsOn = feature('integrations');
  const tabs = TABS.filter(([, , f]) => (f ? feature(f) : mcpOn || integrationsOn));
  const tab = tabs.some(([t]) => t === params.get('tab')) ? params.get('tab') : tabs[0]?.[0];
  useEffect(() => { if (user === null) router.replace('/login'); }, [user, router]);
  if (!user) return <Splash />;
  return (
    <FeatureShell area="automations" tabs={tabs} tab={tab} onTab={(t) => router.replace(`/automations?tab=${t}`)} tabsLabel="Automations" tool={['scheduled', 'workflows', 'agent']}
      off={<p className={empty}>Automations are switched off on this site.</p>}>
      {tab === 'scheduled' && <SchedulesTab />}
      {tab === 'workflows' && <WorkflowsTab />}
      {tab === 'agent' && <AgentTab />}
      {tab === 'connections' && <ConnectionsTab mcpOn={mcpOn} integrationsOn={integrationsOn} />}
    </FeatureShell>
  );
}

export default function Page() {
  return <Suspense fallback={<Splash />}><AutomationsPage /></Suspense>;
}
