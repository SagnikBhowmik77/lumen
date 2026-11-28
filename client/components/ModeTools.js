'use client';
import { X as XClose } from 'lucide-react';
// Phase G in the chat: the mode picker and its strip (with "End & score" for practice modes), the
// persona duel, story choices as buttons, writing feedback shown on the person's own text, and a
// recipe card that scales to servings.
import { useEffect, useMemo, useState } from 'react';
import { api } from '@/lib/api';
import { Markdown } from '@/lib/markdown';
import { Button } from './ui';

const input = 'w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm dark:border-stone-700 dark:bg-stone-900';
const ROLEPLAYS = [['job_interview', 'Job interview (fresher IT role)'], ['viva', 'College viva'], ['customer_complaint', 'Upset customer call'],
  ['salary_talk', 'Asking for a raise'], ['visa_interview', 'Visa interview'], ['parent_talk', 'Convincing parents about my career'], ['custom', 'Something else…']];
const DEFAULTS = {
  exam: { board: 'CBSE', marks: 5 }, writing: { kind: 'essay' }, time_travel: { who: '', year: '' }, roleplay: { scenario: 'job_interview', custom: '' },
  language: { language: 'bn', level: 'beginner' }, debate: { topic: '', side: 'for' }, story: { genre: '' }, recipe: { servings: 2, diet: 'veg' },
};

let optionsLoad = null;
export function useModeOptions() {
  const [o, setO] = useState(null);
  useEffect(() => {
    optionsLoad ??= api('/api/ai/options').catch((err) => { optionsLoad = null; throw err; });
    optionsLoad.then(setO).catch(() => {});
  }, []);
  return o;
}

export function modeSummary(mode, options) {
  if (!mode) return '';
  const def = options?.modes?.find((m) => m.id === mode.id);
  const o = mode.options ?? {};
  const bits = {
    exam: [o.board, o.marks && `${o.marks} marks`], writing: [o.kind], time_travel: [o.who, o.year],
    roleplay: [o.scenario === 'custom' ? o.custom : ROLEPLAYS.find(([k]) => k === o.scenario)?.[1]],
    language: [options?.languages?.find((l) => l.code === o.language)?.name, o.level], debate: [o.topic && `“${o.topic}”`, o.side && `you argue ${o.side}`],
    story: [o.genre], recipe: [o.servings && `${o.servings} servings`, o.diet !== 'any' && o.diet],
  }[mode.id] ?? [];
  return [def ? `${def.emoji} ${def.label}` : mode.id, ...bits.filter(Boolean)].join(' · ');
}

export function ModeDialog({ open, current, onClose, onSave }) {
  const options = useModeOptions();
  const [id, setId] = useState(current?.id ?? 'none');
  const [form, setForm] = useState({ ...(DEFAULTS[current?.id] ?? {}), ...(current?.options ?? {}) });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (open) { setId(current?.id ?? 'none'); setForm({ ...(DEFAULTS[current?.id] ?? {}), ...(current?.options ?? {}) }); setError(''); } }, [open, current]);
  if (!open) return null;
  const pick = (m) => { setId(m); setForm({ ...(DEFAULTS[m] ?? {}), ...(m === current?.id ? current.options : {}) }); };
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  async function save(e) {
    e.preventDefault();
    const opts = Object.fromEntries(Object.entries(form).filter(([, v]) => v !== '' && v != null));
    setSaving(true);
    setError('');
    try { await onSave(id === 'none' ? null : { id, options: opts }); onClose(); } catch (err) { setError(err.message); } finally { setSaving(false); }
  }
  const field = (label, el) => <label className="block text-sm"><span className="mb-1 block font-medium">{label}</span>{el}</label>;
  return (
    <div className="fixed inset-0 z-50 grid animate-fade-in place-items-center bg-stone-950/40 p-3 backdrop-blur-[2px]" onClick={onClose}>
      <form role="dialog" aria-modal="true" aria-label="Chat mode" onSubmit={save} onClick={(e) => e.stopPropagation()}
        className="flex max-h-[90dvh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-line bg-surface-2 shadow-lg animate-fade-up">
        <div className="flex items-center justify-between border-b border-stone-200 px-4 py-3 dark:border-stone-800">
          <h2 className="font-semibold">How should {current ? 'this chat' : 'the new chat'} work?</h2>
          <Button variant="ghost" type="button" onClick={onClose} aria-label="Close modes" className="px-2 py-1"><XClose aria-hidden className="h-4 w-4" /></Button>
        </div>
        <div className="overflow-y-auto p-4">
          <div role="radiogroup" aria-label="Modes" className="grid gap-2 sm:grid-cols-2">
            {[{ id: 'none', emoji: '💬', label: 'Normal chat', hint: 'Lumen as usual' }, ...(options?.modes ?? [])].map((m) => (
              <button key={m.id} type="button" role="radio" aria-checked={id === m.id} onClick={() => pick(m.id)}
                className={`rounded-xl border p-2.5 text-left text-sm transition ${id === m.id ? 'border-lumen-500 bg-lumen-50 ring-1 ring-lumen-400 dark:bg-lumen-700/20' : 'border-stone-200 hover:border-lumen-300 dark:border-stone-700'}`}>
                <span className="font-medium">{m.emoji} {m.label}</span>{m.scored && <span className="ml-1 text-[10px] text-lumen-700 dark:text-lumen-300">scored</span>}
                <span className="block text-xs text-stone-500">{m.hint}</span>
              </button>
            ))}
          </div>
          <div className="mt-4 space-y-3">
            {id === 'exam' && (<>
              {field('Board / exam', <select aria-label="Board" className={input} value={form.board} onChange={set('board')}>{(options?.boards ?? []).map((b) => <option key={b}>{b}</option>)}</select>)}
              {field('Marks per question', <select aria-label="Marks" className={input} value={form.marks} onChange={set('marks')}>{(options?.marks ?? []).map((m) => <option key={m} value={m}>{m} marks</option>)}</select>)}
            </>)}
            {id === 'writing' && field('What are you writing?', <select aria-label="Kind of writing" className={input} value={form.kind} onChange={set('kind')}>
              {[['essay', 'Essay'], ['email', 'Email'], ['application', 'Application / letter'], ['sop', 'Statement of purpose'], ['story', 'Story'], ['other', 'Something else']].map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>)}
            {id === 'time_travel' && (<>
              {field('Who do you want to talk to?', <input aria-label="Historical figure" className={input} required minLength={2} maxLength={120} placeholder="e.g. Rabindranath Tagore" value={form.who} onChange={set('who')} />)}
              {field('In which year? (optional)', <input aria-label="Year" type="number" className={input} min={-3000} max={2000} placeholder="e.g. 1913" value={form.year ?? ''} onChange={set('year')} />)}
            </>)}
            {id === 'roleplay' && (<>
              {field('Practise', <select aria-label="Situation" className={input} value={form.scenario} onChange={set('scenario')}>{ROLEPLAYS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>)}
              {form.scenario === 'custom' && field('Describe it', <input aria-label="Describe the situation" className={input} required minLength={3} maxLength={200} placeholder="e.g. a landlord refusing to return my deposit" value={form.custom} onChange={set('custom')} />)}
            </>)}
            {id === 'language' && (<>
              {field('Language I am learning', <select aria-label="Language to learn" className={input} value={form.language} onChange={set('language')}>{(options?.languages ?? []).filter((l) => l.code !== 'auto').map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}</select>)}
              {field('My level', <select aria-label="Level" className={input} value={form.level} onChange={set('level')}><option value="beginner">Beginner</option><option value="intermediate">Intermediate</option><option value="advanced">Advanced</option></select>)}
            </>)}
            {id === 'debate' && (<>
              {field('Motion', <input aria-label="Debate topic" className={input} required minLength={3} maxLength={200} placeholder="e.g. Online classes are better than offline classes" value={form.topic} onChange={set('topic')} />)}
              {field('I argue', <select aria-label="My side" className={input} value={form.side} onChange={set('side')}><option value="for">For the motion</option><option value="against">Against the motion</option></select>)}
            </>)}
            {id === 'story' && field('Kind of story (optional)', <input aria-label="Genre" className={input} maxLength={60} placeholder="e.g. a mystery in old Kolkata" value={form.genre ?? ''} onChange={set('genre')} />)}
            {id === 'recipe' && (<>
              {field('Servings', <input aria-label="Servings" type="number" min={1} max={20} className={input} value={form.servings} onChange={set('servings')} />)}
              {field('Diet', <select aria-label="Diet" className={input} value={form.diet} onChange={set('diet')}>{['any', 'veg', 'vegan', 'eggetarian', 'jain'].map((d) => <option key={d} value={d}>{d === 'any' ? 'Anything' : d[0].toUpperCase() + d.slice(1)}</option>)}</select>)}
              <p className="text-xs text-stone-500">Tip: send a 📷 photo of your fridge and ask what you can cook.</p>
            </>)}
          </div>
          {error && <p role="alert" className="mt-3 text-sm text-red-600">{error}</p>}
        </div>
        <div className="flex justify-end gap-2 border-t border-stone-200 px-4 py-3 dark:border-stone-800">
          <Button variant="ghost" type="button" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={saving}>{saving ? 'Saving…' : id === 'none' ? 'Use normal chat' : 'Use this mode'}</Button>
        </div>
      </form>
    </div>
  );
}

// Under the header: the mode in use, Change, and End & score for practice modes.
export function ModeStrip({ chat, pendingMode, canEdit, onChange, onScored }) {
  const options = useModeOptions();
  const mode = chat ? chat.mode : pendingMode;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!mode) return null;
  const scored = options?.modes?.find((m) => m.id === mode.id)?.scored;
  async function score() {
    setBusy(true);
    setError('');
    try { const r = await api(`/api/chats/${chat.id}/score`, { method: 'POST' }); onScored(r.modeResult); } catch (err) { setError(err.message); } finally { setBusy(false); }
  }
  const r = chat?.modeResult;
  return (
    <div className="border-b border-stone-200 bg-lumen-50/60 px-4 py-1.5 text-xs dark:border-stone-800 dark:bg-lumen-700/10">
      <div className="mx-auto flex max-w-3xl flex-wrap items-center gap-2">
        <span aria-label="Chat mode in use" className="font-medium text-lumen-800 dark:text-lumen-200">{modeSummary(mode, options)}</span>
        {canEdit && <button type="button" onClick={onChange} className="rounded border border-lumen-300 px-1.5 hover:bg-lumen-100 dark:border-lumen-700">Change</button>}
        {scored && chat && <button type="button" onClick={score} disabled={busy} className="ml-auto rounded bg-lumen-500 px-2 py-0.5 font-medium text-stone-950 disabled:opacity-50">{busy ? 'Scoring…' : '🏁 End & score'}</button>}
        {error && <span role="alert" className="w-full text-red-600">{error}</span>}
      </div>
      {r && (
        <div role="region" aria-label="Your score" className="mx-auto mt-1.5 max-w-3xl rounded-xl border border-lumen-300 bg-white p-3 text-sm dark:border-lumen-800 dark:bg-stone-900">
          <p className="text-base font-semibold">🏁 {r.score}/10 <span className="text-xs font-normal text-stone-500">after {r.turns} turns</span></p>
          <p className="mt-1">{r.summary}</p>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            <div><p className="text-xs font-medium text-emerald-700 dark:text-emerald-400">Went well</p><ul className="list-disc pl-5">{r.strengths.map((x) => <li key={x}>{x}</li>)}</ul></div>
            <div><p className="text-xs font-medium text-amber-700 dark:text-amber-400">Try next time</p><ul className="list-disc pl-5">{r.improve.map((x) => <li key={x}>{x}</li>)}</ul></div>
          </div>
        </div>
      )}
    </div>
  );
}

// ⚔️ The same question to two personas, side by side.
export function DuelDialog({ open, onClose, personas = [], botName = 'Lumen' }) {
  const [builtIns, setBuiltIns] = useState([]);
  const [a, setA] = useState('builtin:tutor');
  const [b, setB] = useState('');
  const [question, setQuestion] = useState('');
  const [result, setResult] = useState(null);
  const [state, setState] = useState('');
  useEffect(() => { if (open) api('/api/personas').then((r) => setBuiltIns(r.builtIns ?? [])).catch(() => {}); }, [open]);
  if (!open) return null;
  const choices = [['', `💡 ${botName} itself`], ...builtIns.map((p) => [`builtin:${p.key}`, `${p.emoji} ${p.name}`]), ...personas.map((p) => [p.id, `${p.emoji} ${p.name} (mine)`])];
  async function ask(e) {
    e.preventDefault();
    setState('loading');
    setResult(null);
    try { setResult(await api('/api/ai/duel', { method: 'POST', body: { question: question.trim(), a, b } })); setState(''); } catch (err) { setState(err.message); }
  }
  const pickSelect = (label, value, onChange) => (
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className={input}>{choices.map(([v, l]) => <option key={v || 'self'} value={v}>{l}</option>)}</select>
  );
  return (
    <div className="fixed inset-0 z-50 grid animate-fade-in place-items-center bg-stone-950/40 p-3 backdrop-blur-[2px]" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Persona duel" onClick={(e) => e.stopPropagation()} className="flex max-h-[92dvh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-line bg-surface-2 shadow-lg animate-fade-up">
        <div className="flex items-center justify-between border-b border-stone-200 px-4 py-3 dark:border-stone-800">
          <h2 className="font-semibold">⚔️ Persona duel</h2>
          <Button variant="ghost" onClick={onClose} aria-label="Close duel" className="px-2 py-1"><XClose aria-hidden className="h-4 w-4" /></Button>
        </div>
        <form onSubmit={ask} className="space-y-2 border-b border-stone-200 p-4 dark:border-stone-800">
          <div className="grid gap-2 sm:grid-cols-2">{pickSelect('First persona', a, setA)}{pickSelect('Second persona', b, setB)}</div>
          <div className="flex gap-2">
            <input aria-label="Duel question" value={question} onChange={(e) => setQuestion(e.target.value)} required minLength={2} maxLength={4000} placeholder="Ask both the same question…" className={input} />
            <Button type="submit" disabled={state === 'loading' || a === b}>{state === 'loading' ? 'Asking…' : 'Ask both'}</Button>
          </div>
          <p className="text-xs text-stone-500">{a === b ? 'Pick two different personas.' : 'Uses 2 of your daily messages.'}</p>
          {state && state !== 'loading' && <p role="alert" className="text-sm text-red-600">{state}</p>}
        </form>
        <div className="grid flex-1 gap-3 overflow-y-auto p-4 sm:grid-cols-2">
          {(result?.answers ?? []).map((x, i) => (
            <section key={i} aria-label={`Answer from ${x.persona.name}`} className="rounded-xl border border-stone-200 p-3 dark:border-stone-700">
              <h3 className="mb-2 font-medium">{x.persona.emoji} {x.persona.name}</h3>
              {x.error ? <p role="alert" className="text-sm text-red-600">{x.error.message}</p> : <div className="text-sm"><Markdown text={x.text} /></div>}
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}

// 📖 Story builder: the 3 choices for what happens next.
export function Choices({ items, onChoice }) {
  const list = (Array.isArray(items) ? items : []).map(String).slice(0, 5);
  if (!list.length) return null;
  return (
    <div role="group" aria-label="What happens next?" className="not-prose my-3 space-y-1.5">
      <p className="text-xs font-medium text-stone-500">What happens next?</p>
      {list.map((c, i) => (
        <button key={c} type="button" disabled={!onChoice} onClick={() => onChoice?.(c)}
          className="block w-full rounded-xl border border-lumen-300 bg-lumen-50 px-3 py-2 text-left text-sm text-lumen-700 transition hover:bg-lumen-100 disabled:opacity-60 dark:border-lumen-700 dark:bg-lumen-700/10 dark:text-lumen-100">
          <span className="mr-1 font-semibold">{i + 1}.</span>{c}
        </button>
      ))}
    </div>
  );
}

// ✍️ Writing feedback: the person's own text with numbered marks, and the comments beside them.
export function WritingFeedback({ spec, original = '' }) {
  const comments = (Array.isArray(spec?.comments) ? spec.comments : []).filter((c) => c?.comment).slice(0, 12);
  const parts = useMemo(() => {
    const found = comments.map((c, i) => ({ i, at: c.quote ? original.indexOf(c.quote) : -1, len: c.quote?.length ?? 0 }))
      .filter((x) => x.at >= 0).sort((x, y) => x.at - y.at);
    const out = [];
    let pos = 0;
    for (const x of found) {
      if (x.at < pos) continue;
      out.push({ text: original.slice(pos, x.at) }, { text: original.slice(x.at, x.at + x.len), n: x.i + 1 });
      pos = x.at + x.len;
    }
    out.push({ text: original.slice(pos) });
    return out;
  }, [comments, original]);
  return (
    <div aria-label="Writing feedback" className="not-prose my-3 rounded-xl border border-line bg-surface-2 p-3 text-sm dark:border-stone-700">
      <p className="font-semibold">✍️ Feedback{Number.isFinite(Number(spec?.score)) && <span className="ml-2 rounded-full bg-lumen-100 px-2 py-0.5 text-xs text-lumen-800 dark:bg-lumen-700/30 dark:text-lumen-200">{spec.score}/10</span>}</p>
      {spec?.summary && <p className="mt-1 text-stone-700 dark:text-stone-300">{spec.summary}</p>}
      <div className="mt-3 grid gap-3 md:grid-cols-[1fr_16rem]">
        {original && (
          <div aria-label="Your text with comments" className="whitespace-pre-wrap rounded-lg bg-stone-50 p-3 leading-7 dark:bg-stone-950">
            {parts.map((p, k) => (p.n ? (
              <mark key={k} className="rounded bg-amber-200/70 px-0.5 dark:bg-amber-700/40 dark:text-inherit" title={comments[p.n - 1].comment}>
                {p.text}<sup className="ml-0.5 font-semibold text-amber-700 dark:text-amber-300">{p.n}</sup>
              </mark>
            ) : <span key={k}>{p.text}</span>))}
          </div>
        )}
        <ol className="space-y-2">
          {comments.map((c, i) => (
            <li key={i} className="rounded-lg border-l-4 border-amber-400 bg-amber-50 p-2 dark:bg-amber-950/30">
              <span className="mr-1 font-semibold">{i + 1}.</span>{c.quote && <q className="italic text-stone-600 dark:text-stone-400">{c.quote}</q>} {c.comment}
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}

// 🍳 A recipe that scales: quantities follow the servings you pick.
const nice = (n) => (n >= 50 ? Math.round(n / 5) * 5 : n >= 10 ? Math.round(n) : Math.round(n * 10) / 10);
export function Recipe({ spec }) {
  const base = Math.max(1, Number(spec.servings) || 1);
  const [servings, setServings] = useState(base);
  const [copied, setCopied] = useState(false);
  const items = (Array.isArray(spec.ingredients) ? spec.ingredients : []).slice(0, 40);
  const line = (x) => {
    const q = Number(x.qty);
    return q > 0 ? `${nice((q * servings) / base)}${x.unit ? ` ${x.unit}` : ''} ${x.item}` : `${x.item} (to taste)`;
  };
  return (
    <div aria-label="Recipe" className="not-prose my-3 rounded-xl border border-line bg-surface-2 p-3 text-sm dark:border-stone-700">
      <div className="flex flex-wrap items-center gap-2">
        <p className="font-semibold">🍳 {spec.title ?? 'Recipe'}</p>
        {spec.minutes && <span className="text-xs text-stone-500">⏱ {spec.minutes} min</span>}
        <span className="ml-auto flex items-center gap-1">
          <button type="button" aria-label="Fewer servings" onClick={() => setServings((s) => Math.max(1, s - 1))} className="rounded border border-stone-300 px-2 dark:border-stone-700">−</button>
          <span aria-label="Servings" className="w-20 text-center tabular-nums">{servings} serving{servings > 1 ? 's' : ''}</span>
          <button type="button" aria-label="More servings" onClick={() => setServings((s) => Math.min(50, s + 1))} className="rounded border border-stone-300 px-2 dark:border-stone-700">+</button>
        </span>
      </div>
      <ul aria-label="Ingredients" className="mt-2 grid list-disc gap-x-6 pl-5 sm:grid-cols-2">{items.map((x, i) => <li key={i}>{line(x)}</li>)}</ul>
      {Array.isArray(spec.steps) && <ol className="mt-2 list-decimal space-y-1 pl-5">{spec.steps.slice(0, 30).map((s, i) => <li key={i}>{String(s)}</li>)}</ol>}
      <button type="button" className="mt-2 rounded border border-stone-300 px-2 py-0.5 text-xs dark:border-stone-700"
        onClick={() => navigator.clipboard.writeText(items.map(line).join('\n')).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }).catch(() => {})}>
        {copied ? '✓ Copied' : '🛒 Copy shopping list'}
      </button>
    </div>
  );
}
