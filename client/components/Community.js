'use client';
import { dateLocale } from '@/lib/format';
import { X as XClose } from 'lucide-react';
// Phase N: community. The prompt gallery (share, upvote, use, save as my own /command), achievement
// badges, the feature-idea board, and "What's new" (a page tab plus a popup for unseen notes).
import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useSite } from '@/lib/site';
import { Button } from './ui';

const card = 'rounded-xl border border-line bg-surface-2 p-4';
const input = 'w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm dark:border-stone-700 dark:bg-stone-950';
const select = input.replace('w-full ', '');
const empty = 'rounded-xl border border-dashed border-stone-300 p-6 text-center text-sm text-stone-500 dark:border-stone-700';
const dateOnly = (d) => new Date(d).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short', year: 'numeric' });
const CATEGORIES = [['study', '📚 Study'], ['work', '💼 Work'], ['writing', '✍️ Writing'], ['coding', '💻 Coding'], ['fun', '🎉 Fun'], ['other', '✨ Other']];
const catLabel = Object.fromEntries(CATEGORIES);

function VoteButton({ voted, votes, onClick, disabled, label }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} aria-pressed={voted} aria-label={label}
      className={`flex w-12 shrink-0 flex-col items-center self-start rounded-lg border px-2 py-1 text-xs ${voted ? 'border-lumen-500 bg-lumen-50 text-lumen-700 dark:bg-lumen-700/20 dark:text-lumen-300' : 'border-stone-200 dark:border-stone-700'} disabled:opacity-50`}>
      <span aria-hidden>▲</span><span className="font-semibold">{votes}</span>
    </button>
  );
}

// ---------------------------------------------------------------------------------------------
// Prompt gallery

const commandFrom = (title) => title.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24).replace(/-+$/, '') || 'prompt';

export function GalleryTab() {
  const [sort, setSort] = useState('top');
  const [category, setCategory] = useState('');
  const [q, setQ] = useState('');
  const [prompts, setPrompts] = useState(null);
  const [status, setStatus] = useState('');
  const [sharing, setSharing] = useState(false);
  const [form, setForm] = useState({ title: '', text: '', category: 'study' });
  const load = useCallback(() => {
    const qs = new URLSearchParams({ sort, ...(category && { category }), ...(q.trim() && { q: q.trim() }) });
    return api(`/api/community/gallery?${qs}`).then((r) => setPrompts(r.prompts)).catch((err) => setStatus(err.message));
  }, [sort, category, q]);
  useEffect(() => { const id = setTimeout(load, q ? 300 : 0); return () => clearTimeout(id); }, [load, q]);
  const replace = (p) => setPrompts((list) => list.map((x) => (x.id === p.id ? p : x)));

  async function share(e) {
    e.preventDefault();
    try {
      const r = await api('/api/community/gallery', { method: 'POST', body: form });
      setPrompts((list) => [r.prompt, ...(list ?? [])]);
      setForm({ title: '', text: '', category: form.category });
      setSharing(false);
      setStatus('Shared with everyone. Thank you!');
    } catch (err) { setStatus(err.message); }
  }
  async function vote(p) {
    replace({ ...p, voted: !p.voted, votes: p.votes + (p.voted ? -1 : 1) });
    try { replace((await api(`/api/community/gallery/${p.id}/vote`, { method: 'POST' })).prompt); } catch (err) { replace(p); setStatus(err.message); }
  }
  async function copy(p) {
    try {
      await navigator.clipboard?.writeText(p.text).catch(() => {});
      replace((await api(`/api/community/gallery/${p.id}/use`, { method: 'POST' })).prompt);
      setStatus(`Copied “${p.title}”. Paste it into a chat.`);
    } catch (err) { setStatus(err.message); }
  }
  async function save(p) {
    try {
      await api('/api/prompts', { method: 'POST', body: { command: commandFrom(p.title), title: p.title.slice(0, 60), text: p.text } });
      replace((await api(`/api/community/gallery/${p.id}/use`, { method: 'POST' })).prompt);
      setStatus(`Saved. Type /${commandFrom(p.title)} in any chat to use it.`);
    } catch (err) { setStatus(err.message); }
  }
  async function remove(p) {
    if (!window.confirm(`Delete “${p.title}” from the gallery?`)) return;
    try { await api(`/api/community/gallery/${p.id}`, { method: 'DELETE' }); setPrompts((l) => l.filter((x) => x.id !== p.id)); } catch (err) { setStatus(err.message); }
  }

  return (
    <div aria-label="Prompt gallery">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search prompts…" aria-label="Search prompts" className={`${input} max-w-xs`} />
        <select value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Category" className={select}>
          <option value="">All</option>
          {CATEGORIES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort" className={select}>
          <option value="top">Most votes</option><option value="new">Newest</option>
        </select>
        <Button className="ml-auto" onClick={() => setSharing((s) => !s)}>{sharing ? 'Cancel' : '+ Share a prompt'}</Button>
      </div>
      {sharing && (
        <form onSubmit={share} className={`${card} mb-3 space-y-2`} aria-label="Share a prompt">
          <input required minLength={3} maxLength={80} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Title, e.g. Exam revision planner" aria-label="Prompt title" className={input} />
          <textarea required minLength={10} maxLength={2000} rows={4} value={form.text} onChange={(e) => setForm({ ...form, text: e.target.value })} placeholder="The prompt. Use {subject}-style blanks for things people fill in." aria-label="Prompt text" className={input} />
          <div className="flex flex-wrap items-center gap-2">
            <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} aria-label="Prompt category" className={select}>
              {CATEGORIES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
            <span className="text-xs text-stone-500">Everyone signed in can see it, with your first name.</span>
            <Button type="submit" className="ml-auto">Share</Button>
          </div>
        </form>
      )}
      {status && <p role="status" className="mb-2 text-sm text-stone-600 dark:text-stone-300">{status}</p>}
      {!prompts ? <p className="text-sm text-stone-500">Loading…</p> : !prompts.length ? <p className={empty}>No prompts here yet. Share the first one!</p> : (
        <ul className="space-y-2">
          {prompts.map((p) => (
            <li key={p.id} className={`${card} flex gap-3`}>
              <VoteButton voted={p.voted} votes={p.votes} disabled={p.mine} onClick={() => vote(p)} label={p.mine ? `${p.votes} votes (your prompt)` : `Upvote ${p.title}`} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline gap-x-2">
                  <h3 className="font-medium">{p.title}</h3>
                  <span className="text-xs text-stone-500">{catLabel[p.category]} · by {p.mine ? 'you' : p.author} · used {p.uses}×</span>
                </div>
                <p className="mt-1 whitespace-pre-wrap text-sm text-stone-700 dark:text-stone-300">{p.text}</p>
                <div className="mt-2 flex flex-wrap gap-2 text-xs">
                  <Button variant="ghost" className="px-2 py-1" onClick={() => copy(p)}>📋 Copy</Button>
                  <Button variant="ghost" className="px-2 py-1" onClick={() => save(p)}>💾 Save to my prompts</Button>
                  {p.mine && <Button variant="ghost" className="px-2 py-1 text-red-600" onClick={() => remove(p)}>Delete</Button>}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Badges

export function BadgesTab() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  // Newly earned badges are kept if the check runs twice (React dev mode runs effects twice).
  useEffect(() => {
    api('/api/community/badges').then((r) => setData((prev) => ({ ...r, newlyEarned: [...new Set([...(prev?.newlyEarned ?? []), ...r.newlyEarned])] }))).catch((err) => setError(err.message));
  }, []);
  if (error) return <p role="alert" className="text-sm text-red-600">{error}</p>;
  if (!data) return <p className="text-sm text-stone-500">Checking your badges…</p>;
  const earned = data.badges.filter((b) => b.earned).length;
  return (
    <div aria-label="Badges">
      <p className="mb-3 text-sm text-stone-500">{earned} of {data.badges.length} earned. Badges come from what you actually do in Lumen.</p>
      {data.newlyEarned.length > 0 && <p role="status" className="mb-3 rounded-lg bg-lumen-50 px-3 py-2 text-sm text-lumen-700 dark:bg-lumen-700/20 dark:text-lumen-300">🎉 New: {data.badges.filter((b) => data.newlyEarned.includes(b.key)).map((b) => b.name).join(', ')}</p>}
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {data.badges.map((b) => (
          <li key={b.key} className={`${card} text-center ${b.earned ? '' : 'opacity-60 grayscale'}`} aria-label={`${b.name}: ${b.earned ? `earned ${dateOnly(b.earnedAt)}` : 'not yet earned'}`}>
            <div className="text-3xl" aria-hidden>{b.earned ? b.emoji : '🔒'}</div>
            <div className="mt-1 font-medium">{b.name}</div>
            <div className="text-xs text-stone-500">{b.how}</div>
            {b.earned && <div className="mt-1 text-xs text-lumen-700 dark:text-lumen-300">Earned {dateOnly(b.earnedAt)}</div>}
          </li>
        ))}
      </ul>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Feature ideas

const STATUS = { open: ['Open', 'bg-stone-100 text-stone-700 dark:bg-stone-800 dark:text-stone-300'], planned: ['Planned', 'bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-200'], in_progress: ['Being built', 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200'], done: ['Done', 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200'], declined: ['Not planned', 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-200'] };

export function IdeasTab({ admin = false }) {
  const [ideas, setIdeas] = useState(null);
  const [sort, setSort] = useState('top');
  const [status, setStatus] = useState('');
  const [msg, setMsg] = useState('');
  const [form, setForm] = useState({ title: '', details: '' });
  const load = useCallback(() => api(`/api/community/ideas?${new URLSearchParams({ sort, ...(status && { status }) })}`).then((r) => setIdeas(r.ideas)).catch((err) => setMsg(err.message)), [sort, status]);
  useEffect(() => { load(); }, [load]);
  const replace = (i) => setIdeas((list) => list.map((x) => (x.id === i.id ? i : x)));
  async function add(e) {
    e.preventDefault();
    try {
      const r = await api('/api/community/ideas', { method: 'POST', body: form });
      setIdeas((l) => [r.idea, ...(l ?? [])]);
      setForm({ title: '', details: '' });
      setMsg('Thanks! Others can vote for it now.');
    } catch (err) { setMsg(err.message); }
  }
  async function vote(i) {
    replace({ ...i, voted: !i.voted, votes: i.votes + (i.voted ? -1 : 1) });
    try { replace((await api(`/api/community/ideas/${i.id}/vote`, { method: 'POST' })).idea); } catch (err) { replace(i); setMsg(err.message); }
  }
  async function decide(i, newStatus) {
    const reply = window.prompt(`Reply to everyone who voted for “${i.title}” (optional):`, i.adminReply ?? '');
    if (reply === null) return;
    try { replace((await api(`/api/admin/ideas/${i.id}`, { method: 'PATCH', body: { status: newStatus, adminReply: reply } })).idea); } catch (err) { setMsg(err.message); }
  }
  return (
    <div aria-label="Feature ideas">
      <form onSubmit={add} className={`${card} mb-3 space-y-2`} aria-label="Suggest a feature">
        <input required minLength={5} maxLength={120} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Suggest a feature, e.g. Dark mode for PDFs" aria-label="Idea title" className={input} />
        <textarea maxLength={2000} rows={2} value={form.details} onChange={(e) => setForm({ ...form, details: e.target.value })} placeholder="Why would it help? (optional)" aria-label="Idea details" className={input} />
        <div className="flex justify-end"><Button type="submit">Suggest</Button></div>
      </form>
      <div className="mb-3 flex gap-2">
        <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort ideas" className={select}><option value="top">Most votes</option><option value="new">Newest</option></select>
        <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Filter by status" className={select}>
          <option value="">Any status</option>
          {Object.entries(STATUS).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}
        </select>
      </div>
      {msg && <p role="status" className="mb-2 text-sm text-stone-600 dark:text-stone-300">{msg}</p>}
      {!ideas ? <p className="text-sm text-stone-500">Loading…</p> : !ideas.length ? <p className={empty}>No ideas yet.</p> : (
        <ul className="space-y-2">
          {ideas.map((i) => (
            <li key={i.id} className={`${card} flex gap-3`}>
              <VoteButton voted={i.voted} votes={i.votes} onClick={() => vote(i)} label={`${i.voted ? 'Remove my vote for' : 'Vote for'} ${i.title}`} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-medium">{i.title}</h3>
                  <span className={`rounded-full px-2 py-0.5 text-xs ${STATUS[i.status][1]}`}>{STATUS[i.status][0]}</span>
                </div>
                {i.details && <p className="mt-1 text-sm text-stone-600 dark:text-stone-400">{i.details}</p>}
                <p className="mt-1 text-xs text-stone-500">by {i.mine ? 'you' : i.author} · {dateOnly(i.createdAt)}</p>
                {i.adminReply && <p className="mt-2 rounded-lg bg-stone-100 px-3 py-2 text-sm dark:bg-stone-800"><span className="font-medium">Team:</span> {i.adminReply}</p>}
                {admin && (
                  <div className="mt-2 flex flex-wrap gap-1 text-xs" aria-label="Admin: set status">
                    {Object.entries(STATUS).filter(([k]) => k !== i.status).map(([k, [l]]) => <button key={k} type="button" onClick={() => decide(i, k)} className="rounded border border-stone-300 px-2 py-0.5 dark:border-stone-700">→ {l}</button>)}
                  </div>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// What's new

function Entries({ entries, unseen = [] }) {
  return (
    <ol className="space-y-3">
      {entries.map((e) => (
        <li key={e.id} className="border-l-2 border-lumen-400 pl-3">
          <div className="flex items-baseline gap-2">
            <h3 className="font-medium">{e.title}</h3>
            {unseen.includes(e.id) && <span className="rounded-full bg-lumen-500 px-1.5 text-[10px] font-semibold uppercase text-white">New</span>}
          </div>
          <p className="text-xs text-stone-500">{dateOnly(e.publishedAt)}</p>
          {e.body && <p className="mt-1 text-sm text-stone-700 dark:text-stone-300">{e.body}</p>}
        </li>
      ))}
    </ol>
  );
}

export function WhatsNewTab({ admin = false }) {
  const [data, setData] = useState(null);
  const [form, setForm] = useState({ title: '', body: '' });
  const [msg, setMsg] = useState('');
  const load = useCallback(() => api('/api/community/whats-new').then(setData).catch((err) => setMsg(err.message)), []);
  useEffect(() => { load().then(() => api('/api/community/whats-new/seen', { method: 'POST' }).catch(() => {})); }, [load]);
  async function publish(e) {
    e.preventDefault();
    try { await api('/api/admin/whats-new', { method: 'POST', body: form }); setForm({ title: '', body: '' }); setMsg('Published. Everyone sees it next time they open Lumen.'); load(); } catch (err) { setMsg(err.message); }
  }
  return (
    <div aria-label="What's new">
      {admin && (
        <form onSubmit={publish} className={`${card} mb-4 space-y-2`} aria-label="Publish a note">
          <input required minLength={3} maxLength={120} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Admin: title of a new note" aria-label="Note title" className={input} />
          <textarea maxLength={2000} rows={2} value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} placeholder="What changed?" aria-label="Note body" className={input} />
          <div className="flex justify-end"><Button type="submit">Publish</Button></div>
        </form>
      )}
      {msg && <p role="status" className="mb-2 text-sm text-stone-600 dark:text-stone-300">{msg}</p>}
      {!data ? <p className="text-sm text-stone-500">Loading…</p> : <Entries entries={data.entries} unseen={data.unseen} />}
    </div>
  );
}

// Shown once over the chat app when there are notes the person has not seen yet.
export function WhatsNewPopup() {
  const { feature } = useSite();
  const on = feature('whats_new');
  const [data, setData] = useState(null);
  useEffect(() => {
    if (!on) return;
    api('/api/community/whats-new').then((r) => { if (r.unseen.length) setData(r); }).catch(() => {});
  }, [on]);
  if (!data) return null;
  const close = () => { setData(null); api('/api/community/whats-new/seen', { method: 'POST' }).catch(() => {}); };
  const fresh = data.entries.filter((e) => data.unseen.includes(e.id));
  return (
    <div className="fixed inset-0 z-50 grid animate-fade-in place-items-center bg-stone-950/40 p-3 backdrop-blur-[2px]" onClick={close}>
      <div role="dialog" aria-modal="true" aria-label="What's new in Lumen" onClick={(e) => e.stopPropagation()} className="max-h-[80vh] w-full max-w-md overflow-y-auto rounded-2xl border border-line bg-surface-2 p-5 shadow-lg animate-fade-up">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-semibold">✨ What&apos;s new</h2>
          <Button variant="ghost" onClick={close} aria-label="Close what's new" className="px-2 py-1"><XClose aria-hidden className="h-4 w-4" /></Button>
        </div>
        <Entries entries={fresh} />
        <div className="mt-4 flex justify-end gap-2">
          <a href="/community?tab=news" className="rounded-lg px-3 py-2 text-sm text-lumen-700 hover:underline dark:text-lumen-300">All updates</a>
          <Button onClick={close}>Got it</Button>
        </div>
      </div>
    </div>
  );
}
