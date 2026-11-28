'use client';
import { dateLocale } from '@/lib/format';
import { X as XClose } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { Button } from './ui';
import { useSite } from '@/lib/site';

// Phase G: a link anyone can open to add a copy of this persona to their own list.
function ShareLink({ p, onChanged }) {
  const { feature } = useSite();
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  if (!feature('persona_sharing')) return null;
  const url = p.shareToken ? `${window.location.origin}/persona/${p.shareToken}` : '';
  const call = async (method) => { setError(''); try { await api(`/api/personas/${p.id}/share`, { method }); await onChanged?.(); } catch (err) { setError(err.message); } };
  if (!p.shareToken) return <Button variant="ghost" className="px-2 py-1" aria-label={`Share ${p.name}`} onClick={() => call('POST')}>🔗 Share</Button>;
  return (
    <span className="flex items-center gap-1">
      <input readOnly aria-label={`Share link for ${p.name}`} value={url} onFocus={(e) => e.target.select()} className="w-40 rounded border border-stone-300 bg-transparent px-1.5 py-0.5 text-xs dark:border-stone-700" />
      <Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => navigator.clipboard.writeText(url).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }).catch(() => {})}>{copied ? '✓' : 'Copy'}</Button>
      <Button variant="ghost" className="px-2 py-1 text-xs" aria-label={`Stop sharing ${p.name}`} onClick={() => call('DELETE')}>Stop</Button>
      {error && <span role="alert" className="text-xs text-red-600">{error}</span>}
    </span>
  );
}

const input = 'w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm dark:border-stone-700 dark:bg-stone-900';
const TONES = ['neutral', 'friendly', 'formal', 'concise', 'playful', 'encouraging'];

// My personas, the built-in ones to add, and a small form to make my own.
export function PersonasPanel({ personas, onChanged }) {
  const [builtIns, setBuiltIns] = useState([]);
  const [form, setForm] = useState({ name: '', emoji: '✨', tone: 'neutral', instructions: '' });
  const [error, setError] = useState('');
  useEffect(() => { api('/api/personas').then((r) => setBuiltIns(r.builtIns)).catch(() => {}); }, []);

  const run = async (fn) => {
    setError('');
    try { await fn(); onChanged(); } catch (err) { setError(err.message); }
  };
  const create = (e) => {
    e.preventDefault();
    run(async () => {
      await api('/api/personas', { method: 'POST', body: form });
      setForm({ name: '', emoji: '✨', tone: 'neutral', instructions: '' });
    });
  };

  return (
    <div className="space-y-5">
      {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}
      <section>
        <h3 className="mb-2 text-sm font-semibold">My personas</h3>
        {personas.length === 0 && <p className="text-sm text-stone-500">None yet. Add a built-in one or make your own below.</p>}
        <ul className="space-y-1.5">
          {personas.map((p) => (
            <li key={p.id} className="flex items-center justify-between gap-2 rounded-lg border border-stone-200 px-3 py-2 dark:border-stone-800">
              <span className="min-w-0"><span className="font-medium">{p.emoji} {p.name}</span><span className="block truncate text-xs text-stone-500">{p.tone} · {p.instructions || p.description || 'No instructions'}</span></span>
              <ShareLink p={p} onChanged={onChanged} />
              <Button variant="ghost" className="px-2 py-1 text-red-600" onClick={() => { if (window.confirm(`Delete the persona "${p.name}"?`)) run(() => api(`/api/personas/${p.id}`, { method: 'DELETE' })); }}>Delete</Button>
            </li>
          ))}
        </ul>
      </section>
      <section>
        <h3 className="mb-2 text-sm font-semibold">Built-in personas</h3>
        <div className="grid gap-1.5 sm:grid-cols-2">
          {builtIns.map((b) => (
            <button key={b.key} type="button" onClick={() => run(() => api(`/api/personas/built-in/${b.key}`, { method: 'POST' }))}
              className="rounded-lg border border-stone-200 px-3 py-2 text-left text-sm transition hover:border-lumen-400 dark:border-stone-800">
              <span className="font-medium">{b.emoji} {b.name}</span><span className="block text-xs text-stone-500">{b.description}</span>
            </button>
          ))}
        </div>
      </section>
      <form onSubmit={create} className="space-y-2">
        <h3 className="text-sm font-semibold">Make your own</h3>
        <div className="flex gap-2">
          <input aria-label="Emoji" className={`${input} w-16 text-center`} maxLength={8} value={form.emoji} onChange={(e) => setForm({ ...form, emoji: e.target.value })} />
          <input aria-label="Persona name" placeholder="Name, e.g. Exam Coach" className={input} maxLength={40} required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <select aria-label="Tone" className={`${input} w-36`} value={form.tone} onChange={(e) => setForm({ ...form, tone: e.target.value })}>
            {TONES.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </div>
        <textarea aria-label="Instructions" placeholder="How should it answer? e.g. Quiz me with one question at the end." rows={3} maxLength={4000}
          className={input} value={form.instructions} onChange={(e) => setForm({ ...form, instructions: e.target.value })} />
        <div className="flex justify-end"><Button type="submit">Add persona</Button></div>
      </form>
    </div>
  );
}

// What Lumen remembers about me: every fact can be deleted; I can add my own.
// Phase I: an end date for a memory (Forever, a week, a month, 3 months, or a date).
const EXPIRY = [['', 'Forever'], ['7', 'For a week'], ['30', 'For a month'], ['90', 'For 3 months'], ['date', 'Until a date…']];
function expiryDate(choice, date) {
  if (!choice) return null;
  if (choice === 'date') return date ? new Date(`${date}T23:59:59`).toISOString() : null;
  return new Date(Date.now() + Number(choice) * 86_400_000).toISOString();
}

export function MemoryPanel() {
  const [data, setData] = useState(null);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [expiry, setExpiry] = useState('');
  const [until, setUntil] = useState('');
  // Conflicts found by the check before saving: [{id, text, reason}].
  const [conflicts, setConflicts] = useState(null);
  const [checking, setChecking] = useState(false);
  const save = (replaces = []) => run(async () => {
    await api('/api/memories', { method: 'POST', body: { text, expiresAt: expiryDate(expiry, until), ...(replaces.length && { replaces }) } });
    setText(''); setExpiry(''); setUntil(''); setConflicts(null);
  });
  async function submit(e) {
    e.preventDefault();
    setError('');
    if (!data.memories.length) return save();
    setChecking(true);
    try {
      const r = await api('/api/memories/check', { method: 'POST', body: { text } });
      if (r.conflicts.length) setConflicts(r.conflicts); else await save();
    } catch { await save(); } finally { setChecking(false); }
  }
  const load = () => api('/api/memories').then(setData).catch((err) => setError(err.message));
  useEffect(() => { load(); }, []);

  const run = async (fn) => {
    setError('');
    try { await fn(); await load(); } catch (err) { setError(err.message); }
  };
  if (!data) return <p className="text-sm text-stone-500">Loading…</p>;
  return (
    <div className="space-y-4">
      {!data.enabled && <p className="rounded-lg bg-stone-100 px-3 py-2 text-sm dark:bg-stone-800">Memory is switched off in General, so nothing new is remembered and these are not used.</p>}
      {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}
      <p className="text-sm text-stone-500">{data.memories.length} of {data.limit} remembered. Lumen uses these in every chat (never in group rooms).</p>
      <ul className="space-y-1.5">
        {data.memories.map((m) => (
          <li key={m.id} className="flex items-center justify-between gap-2 rounded-lg border border-stone-200 px-3 py-2 text-sm dark:border-stone-800">
            <span>{m.text}{m.source === 'chat' && <span className="ml-2 text-xs text-stone-500">from a chat</span>}{m.expiresAt && <span className="ml-2 text-xs text-amber-700 dark:text-amber-400">until {new Date(m.expiresAt).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short' })}</span>}</span>
            <Button variant="ghost" className="px-2 py-1" aria-label={`Forget: ${m.text}`} onClick={() => run(() => api(`/api/memories/${m.id}`, { method: 'DELETE' }))}><XClose aria-hidden className="h-4 w-4" /></Button>
          </li>
        ))}
      </ul>
      <form className="flex flex-wrap gap-2" onSubmit={submit}>
        <input aria-label="Something to remember" placeholder="e.g. I am vegetarian" className={`${input} min-w-0 flex-1`} maxLength={500} required value={text} onChange={(e) => { setText(e.target.value); setConflicts(null); }} />
        <select aria-label="Remember for" value={expiry} onChange={(e) => setExpiry(e.target.value)} className="rounded-lg border border-stone-300 bg-white px-2 text-sm dark:border-stone-700 dark:bg-stone-900">
          {EXPIRY.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        {expiry === 'date' && <input aria-label="Remember until" type="date" required value={until} min={new Date().toISOString().slice(0, 10)} onChange={(e) => setUntil(e.target.value)} className="rounded-lg border border-stone-300 px-2 text-sm dark:border-stone-700 dark:bg-stone-900" />}
        <Button type="submit" disabled={checking}>{checking ? 'Checking…' : 'Add'}</Button>
      </form>
      {conflicts && (
        <div role="alert" aria-label="Memory conflict" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm dark:border-amber-800 dark:bg-amber-950/40">
          <p className="font-medium">This seems to clash with what Lumen remembers:</p>
          <ul className="my-1 list-disc pl-5">{conflicts.map((c) => <li key={c.id}>“{c.text}” <span className="text-stone-500">— {c.reason}</span></li>)}</ul>
          <div className="flex gap-2">
            <Button onClick={() => save(conflicts.map((c) => c.id))}>Replace {conflicts.length > 1 ? 'them' : 'it'}</Button>
            <Button variant="outline" onClick={() => save()}>Keep both</Button>
            <Button variant="ghost" onClick={() => setConflicts(null)}>Cancel</Button>
          </div>
        </div>
      )}
      <a href="/time?tab=timeline" className="block text-sm text-lumen-700 underline dark:text-lumen-300">🧠 See the memory timeline</a>
      {data.memories.length > 0 && (
        <Button variant="outline" className="text-red-600" onClick={() => { if (window.confirm('Forget everything Lumen remembers about you?')) run(() => api('/api/memories', { method: 'DELETE' })); }}>Forget everything</Button>
      )}
    </div>
  );
}
