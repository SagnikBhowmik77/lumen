'use client';
import { dateLocale } from '@/lib/format';
// 🧠 Second brain: ask my past chats (by meaning), my knowledge base, smart folders, tag colours.
// ?tab=<name> opens a tab directly.
import { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useSite } from '@/lib/site';
import { Markdown } from '@/lib/markdown';
import { TAG_COLORS } from '@/lib/categories';
import { Button, Logo, Splash } from '@/components/ui';

const card = 'rounded-xl border border-line bg-surface-2 p-4';
const input = 'w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm dark:border-stone-700 dark:bg-stone-950';
const select = input.replace('w-full ', '');
const empty = 'rounded-xl border border-dashed border-stone-300 p-6 text-center text-sm text-stone-500 dark:border-stone-700';
const date = (d) => new Date(d).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short', year: 'numeric' });
const chatLink = (chatId, messageId) => `/?chat=${chatId}${messageId ? `#m-${messageId}` : ''}`;

function AskTab() {
  const [status, setStatus] = useState(null);
  const [q, setQ] = useState('');
  const [days, setDays] = useState('');
  const [results, setResults] = useState(null);
  const [answer, setAnswer] = useState(null);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const loadStatus = useCallback(() => api('/api/brain/status').then(setStatus).catch(() => {}), []);
  useEffect(() => { loadStatus(); }, [loadStatus]);
  async function index() {
    setBusy('index');
    try {
      let total = 0;
      for (let i = 0; i < 5; i++) { const r = await api('/api/brain/index', { method: 'POST' }); total += r.indexed; if (r.indexed < 60) break; }
      setMsg(total ? `${total} more question(s) are now searchable.` : 'Everything is already searchable.');
      loadStatus();
    } catch (err) { setMsg(err.message); } finally { setBusy(''); }
  }
  async function search(e) {
    e.preventDefault();
    setBusy('search'); setAnswer(null); setMsg('');
    try { setResults((await api(`/api/brain/search?${new URLSearchParams({ q, ...(days && { days }) })}`)).results); } catch (err) { setMsg(err.message); } finally { setBusy(''); }
  }
  async function write() {
    setBusy('answer');
    try { setAnswer(await api('/api/brain/answer', { method: 'POST', body: { q, ...(days && { days: Number(days) }) } })); } catch (err) { setMsg(err.message); } finally { setBusy(''); }
  }
  const behind = status && status.questions > status.indexed;
  return (
    <div aria-label="Ask my past chats" className="space-y-3">
      <form onSubmit={search} className={`${card} space-y-2`}>
        <label className="block text-sm font-medium" htmlFor="brain-q">Ask your past chats</label>
        <div className="flex flex-wrap gap-2">
          <input id="brain-q" required minLength={2} maxLength={500} value={q} onChange={(e) => setQ(e.target.value)} placeholder="e.g. What did Lumen say about my resume?" className={`${input} min-w-0 flex-1`} />
          <select aria-label="When" value={days} onChange={(e) => setDays(e.target.value)} className={select}>
            <option value="">Any time</option><option value="7">Last 7 days</option><option value="30">Last 30 days</option><option value="365">Last year</option>
          </select>
          <Button type="submit" disabled={busy === 'search'}>{busy === 'search' ? 'Searching…' : 'Search'}</Button>
        </div>
        <p className="text-xs text-stone-500">Finds your earlier questions by meaning (in any language), not just matching words.
          {status && <> {status.indexed} of {status.questions} questions searchable.</>}
          {behind && <> <button type="button" onClick={index} disabled={busy === 'index'} className="text-lumen-700 underline dark:text-lumen-300">{busy === 'index' ? 'Working…' : 'Make older ones searchable'}</button></>}
        </p>
      </form>
      {msg && <p role="status" className="text-sm">{msg}</p>}
      {results && (results.length === 0 ? <p className={empty}>Nothing close enough in your chats.</p> : (
        <>
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">{results.length} past question(s)</h2>
            <Button variant="outline" onClick={write} disabled={busy === 'answer'}>{busy === 'answer' ? 'Writing…' : '✨ Write one answer from these'}</Button>
          </div>
          {answer?.answer && (
            <div role="region" aria-label="Answer from your chats" className={`${card} border-lumen-300 dark:border-lumen-700`}>
              <div className="text-sm"><Markdown text={answer.answer} /></div>
              <ol className="mt-2 list-decimal space-y-0.5 pl-5 text-xs text-stone-500">
                {answer.sources.map((s) => <li key={s.messageId}><Link href={chatLink(s.chatId, s.messageId)} className="underline">{s.chatTitle}</Link> · {date(s.at)}</li>)}
              </ol>
            </div>
          )}
          <ul className="space-y-2" data-private aria-label="Past questions">
            {results.map((r) => (
              <li key={r.messageId} className={card}>
                <div className="flex flex-wrap items-baseline gap-2 text-xs text-stone-500">
                  <Link href={chatLink(r.chatId, r.messageId)} className="font-medium text-lumen-700 hover:underline dark:text-lumen-300">{r.chatTitle}</Link>
                  <span>{date(r.at)}</span><span className="ml-auto">match {Math.round(r.score * 100)}%</span>
                </div>
                <p className="mt-1 text-sm font-medium">“{r.question}”</p>
                {r.answer && <p className="mt-1 text-sm text-stone-600 dark:text-stone-400">{r.answer}</p>}
              </li>
            ))}
          </ul>
        </>
      ))}
    </div>
  );
}

function KnowledgeTab() {
  const [items, setItems] = useState(null);
  const [q, setQ] = useState('');
  const [form, setForm] = useState({ kind: 'note', title: '', text: '', url: '', tags: '' });
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api(`/api/brain/knowledge${q ? `?q=${encodeURIComponent(q)}` : ''}`).then((r) => setItems(r.items)).catch((err) => setMsg(err.message)), [q]);
  useEffect(() => { const id = setTimeout(load, q ? 250 : 0); return () => clearTimeout(id); }, [load, q]);
  async function add(e) {
    e.preventDefault();
    setBusy(true); setMsg('');
    try {
      const tags = form.tags.split(',').map((t) => t.trim().toLowerCase()).filter(Boolean);
      const { item } = await api('/api/brain/knowledge', { method: 'POST', body: { kind: form.kind, title: form.title, text: form.text, url: form.url, tags } });
      setItems((l) => [item, ...(l ?? [])]);
      setForm({ ...form, title: '', text: '', url: '', tags: '' });
      setMsg(form.kind === 'link' ? `Saved “${item.title}” with the page’s text.` : 'Saved.');
    } catch (err) { setMsg(err.message); } finally { setBusy(false); }
  }
  async function toggle(it) {
    setItems((l) => l.map((x) => (x.id === it.id ? { ...x, useInAnswers: !x.useInAnswers } : x)));
    try { await api(`/api/brain/knowledge/${it.id}`, { method: 'PATCH', body: { useInAnswers: !it.useInAnswers } }); } catch (err) { setItems((l) => l.map((x) => (x.id === it.id ? it : x))); setMsg(err.message); }
  }
  async function remove(it) {
    if (!window.confirm(`Delete “${it.title}”?`)) return;
    try { await api(`/api/brain/knowledge/${it.id}`, { method: 'DELETE' }); setItems((l) => l.filter((x) => x.id !== it.id)); } catch (err) { setMsg(err.message); }
  }
  return (
    <div aria-label="Knowledge base" className="space-y-3">
      <form onSubmit={add} className={`${card} space-y-2`} aria-label="Add to knowledge base">
        <div className="flex flex-wrap gap-2">
          <select aria-label="Kind" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })} className={select}>
            <option value="note">📝 Note</option><option value="snippet">✂️ Snippet</option><option value="link">🔗 Link</option>
          </select>
          {form.kind === 'link'
            ? <input required type="url" value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} placeholder="https://…" aria-label="Link" className={`${input} min-w-0 flex-1`} />
            : <input required maxLength={120} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Title" aria-label="Title" className={`${input} min-w-0 flex-1`} />}
        </div>
        {form.kind !== 'link' && <textarea required rows={3} maxLength={8000} value={form.text} onChange={(e) => setForm({ ...form, text: e.target.value })} placeholder={form.kind === 'snippet' ? 'Paste the snippet' : 'Write the note'} aria-label="Text" className={input} />}
        <div className="flex flex-wrap items-center gap-2">
          <input value={form.tags} onChange={(e) => setForm({ ...form, tags: e.target.value })} placeholder="Tags, comma separated (optional)" aria-label="Tags" className={`${input} min-w-0 flex-1`} />
          <Button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save'}</Button>
        </div>
        <p className="text-xs text-stone-500">Lumen uses the most relevant items when it answers you (you can switch any item off), and says so in “Why did it say that?”. Links: the page is read once when saved.</p>
      </form>
      {msg && <p role="status" className="text-sm">{msg}</p>}
      <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search your knowledge base…" aria-label="Search knowledge" className={input} />
      {!items ? <p className="text-sm text-stone-500">Loading…</p> : !items.length ? <p className={empty}>Nothing saved yet.</p> : (
        <ul className="space-y-2" data-private aria-label="Knowledge items">
          {items.map((it) => (
            <li key={it.id} className={card}>
              <div className="flex flex-wrap items-center gap-2">
                <span aria-hidden>{{ note: '📝', snippet: '✂️', link: '🔗' }[it.kind]}</span>
                <span className="font-medium">{it.title}</span>
                {it.tags.map((t) => <span key={t} className="rounded bg-stone-100 px-1.5 text-xs dark:bg-stone-800">#{t}</span>)}
                <label className="ml-auto flex items-center gap-1 text-xs"><input type="checkbox" checked={it.useInAnswers} onChange={() => toggle(it)} aria-label={`Use ${it.title} in answers`} />Use in answers</label>
                <Button variant="ghost" className="px-2 py-1 text-xs text-red-600" onClick={() => remove(it)} aria-label={`Delete ${it.title}`}>Delete</Button>
              </div>
              {it.url && <a href={it.url} target="_blank" rel="noreferrer" className="block truncate text-xs text-lumen-700 underline dark:text-lumen-300">{it.url}</a>}
              {it.text && <p className="mt-1 whitespace-pre-wrap text-sm text-stone-700 dark:text-stone-300">{it.text.length > 400 ? `${it.text.slice(0, 400)}…` : it.text}</p>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function FoldersTab({ categories }) {
  const [folders, setFolders] = useState(null);
  const [open, setOpen] = useState(null);
  const [inside, setInside] = useState(null);
  const [form, setForm] = useState({ name: '', emoji: '📁', query: '', tags: '', category: '' });
  const [msg, setMsg] = useState('');
  const load = useCallback(() => api('/api/brain/folders').then((r) => setFolders(r.folders)).catch((err) => setMsg(err.message)), []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    setInside(null);
    if (!open) return;
    api(`/api/brain/folders/${open}/chats`).then((r) => setInside(r.chats)).catch((err) => setMsg(err.message));
  }, [open]);
  async function create(e) {
    e.preventDefault();
    try {
      const tags = form.tags.split(',').map((t) => t.trim().toLowerCase()).filter(Boolean);
      const { folder } = await api('/api/brain/folders', { method: 'POST', body: { name: form.name, emoji: form.emoji || '📁', query: form.query, tags, category: form.category } });
      setFolders((l) => [...(l ?? []), folder]);
      setForm({ name: '', emoji: '📁', query: '', tags: '', category: '' });
      setOpen(folder.id);
      setMsg('');
    } catch (err) { setMsg(err.message); }
  }
  async function remove(f) {
    if (!window.confirm(`Delete the folder “${f.name}”? Its chats stay.`)) return;
    try { await api(`/api/brain/folders/${f.id}`, { method: 'DELETE' }); setFolders((l) => l.filter((x) => x.id !== f.id)); if (open === f.id) setOpen(null); } catch (err) { setMsg(err.message); }
  }
  return (
    <div aria-label="Smart folders" className="space-y-3">
      <form onSubmit={create} className={`${card} space-y-2`} aria-label="New smart folder">
        <div className="flex gap-2">
          <input maxLength={8} value={form.emoji} onChange={(e) => setForm({ ...form, emoji: e.target.value })} aria-label="Folder emoji" className={`${input} w-14 text-center`} />
          <input required maxLength={60} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Folder name, e.g. JavaScript" aria-label="Folder name" className={`${input} min-w-0 flex-1`} />
        </div>
        <input maxLength={200} value={form.query} onChange={(e) => setForm({ ...form, query: e.target.value })} placeholder="Chats about… (by meaning), e.g. JavaScript and web development" aria-label="Chats about" className={input} />
        <div className="flex flex-wrap gap-2">
          <input value={form.tags} onChange={(e) => setForm({ ...form, tags: e.target.value })} placeholder="and/or tags (comma separated)" aria-label="Folder tags" className={`${input} min-w-0 flex-1`} />
          <select aria-label="Folder category" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className={select}>
            <option value="">Any category</option>{categories.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <Button type="submit">Create folder</Button>
        </div>
        <p className="text-xs text-stone-500">Folders fill themselves: new chats on the topic show up without moving anything.</p>
      </form>
      {msg && <p role="status" className="text-sm">{msg}</p>}
      {!folders ? <p className="text-sm text-stone-500">Loading…</p> : !folders.length ? <p className={empty}>No smart folders yet.</p> : (
        <ul className="space-y-2">
          {folders.map((f) => (
            <li key={f.id} className={card}>
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" onClick={() => setOpen(open === f.id ? null : f.id)} aria-expanded={open === f.id} className="font-medium hover:underline">{f.emoji} {f.name}</button>
                <span className="text-xs text-stone-500">{[f.query && `about “${f.query}”`, f.tags.length && f.tags.map((t) => `#${t}`).join(' '), f.category].filter(Boolean).join(' · ')}</span>
                <Button variant="ghost" className="ml-auto px-2 py-1 text-xs text-red-600" onClick={() => remove(f)} aria-label={`Delete folder ${f.name}`}>Delete</Button>
              </div>
              {open === f.id && (!inside ? <p className="mt-2 text-xs text-stone-500">Loading…</p> : !inside.length ? <p className="mt-2 text-xs text-stone-500">No chats match yet.</p> : (
                <ul className="mt-2 space-y-1 text-sm" aria-label={`Chats in ${f.name}`} data-private>
                  {inside.map((c) => <li key={c.id}><Link href={chatLink(c.id)} className="hover:underline">{c.title}</Link> <span className="text-xs text-stone-500">{date(c.lastMessageAt)}</span></li>)}
                </ul>
              ))}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function TagsTab() {
  const { user, setUser } = useAuth();
  const [tags, setTags] = useState(null);
  const colors = user.settings?.tagColors ?? {};
  useEffect(() => { api('/api/chats/tags').then((r) => setTags(r.tags)).catch(() => setTags([])); }, []);
  // Optimistic: the choice shows at once and is undone if saving fails.
  async function save(body, optimistic) {
    const before = user;
    setUser({ ...user, settings: { ...user.settings, ...optimistic } });
    const r = await api('/api/me/settings', { method: 'PATCH', body }).catch(() => null);
    setUser(r?.user ?? before);
  }
  const setColor = (tag, color) => {
    const next = { ...colors };
    if (color) next[tag] = color; else delete next[tag];
    return save({ tagColors: { [tag]: color } }, { tagColors: next });
  };
  const setBrain = (key, value) => save({ brain: { [key]: value } }, { brain: { ...user.settings?.brain, [key]: value } });
  return (
    <div className="space-y-4">
      <section className={card} aria-label="Tag colours">
        <h2 className="mb-2 font-semibold">🏷 Tag colours</h2>
        {!tags ? <p className="text-sm text-stone-500">Loading…</p> : !tags.length ? <p className="text-sm text-stone-500">No tags yet. Add tags to chats from their ⋯ menu.</p> : (
          <ul className="space-y-1.5">
            {tags.map(({ tag, count }) => (
              <li key={tag} className="flex flex-wrap items-center gap-2 text-sm">
                <span className="w-32 truncate">#{tag} <span className="text-xs text-stone-500">({count})</span></span>
                <span role="radiogroup" aria-label={`Colour for ${tag}`} className="flex gap-1">
                  <button type="button" role="radio" aria-checked={!colors[tag]} aria-label="No colour" onClick={() => setColor(tag, '')} className={`h-5 w-5 rounded-full border border-stone-300 dark:border-stone-600 ${!colors[tag] ? 'ring-2 ring-lumen-500' : ''}`} />
                  {Object.entries(TAG_COLORS).map(([c, cls]) => (
                    <button key={c} type="button" role="radio" aria-checked={colors[tag] === c} aria-label={c} onClick={() => setColor(tag, c)} className={`h-5 w-5 rounded-full ${cls} ${colors[tag] === c ? 'ring-2 ring-lumen-500 ring-offset-1' : ''}`} />
                  ))}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className={card} aria-label="Second brain settings">
        <h2 className="mb-2 font-semibold">⚙ Settings</h2>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={user.settings?.brain?.askedBefore !== false} onChange={(e) => setBrain('askedBefore', e.target.checked)} />Show “You asked this before” for a new chat’s first question</label>
        <label className="mt-1 flex items-center gap-2 text-sm"><input type="checkbox" checked={user.settings?.brain?.useKnowledge !== false} onChange={(e) => setBrain('useKnowledge', e.target.checked)} />Use my knowledge base in answers</label>
      </section>
    </div>
  );
}

const TABS = [['ask', '🔎 Ask my chats', 'brain_search'], ['knowledge', '📚 Knowledge base', 'knowledge_base'], ['folders', '🗂 Smart folders', 'smart_folders'], ['tags', '🏷 Tags & settings', 'smart_folders']];

function BrainPage() {
  const { user } = useAuth();
  const { feature } = useSite();
  const router = useRouter();
  const params = useSearchParams();
  const [categories, setCategories] = useState([]);
  useEffect(() => { if (user) api('/api/ai/options').then((o) => setCategories(o.categories ?? [])).catch(() => {}); }, [user]);
  const tabs = TABS.filter(([, , f]) => feature(f));
  const tab = tabs.some(([t]) => t === params.get('tab')) ? params.get('tab') : tabs[0]?.[0];
  useEffect(() => { if (user === null) router.replace('/login'); }, [user, router]);
  if (!user) return <Splash />;
  return (
    <div className="mx-auto max-w-3xl px-4 py-6">
      <div className="mb-4 flex items-center gap-3">
        <Link href="/"><Logo /></Link>
        <span className="text-stone-400">/</span>
        <h1 className="text-lg font-semibold">🧠 Second brain</h1>
        <Link href="/" className="ml-auto text-sm text-lumen-700 hover:underline dark:text-lumen-300">← Back to chats</Link>
      </div>
      <div role="tablist" aria-label="Second brain" className="mb-4 flex gap-1 overflow-x-auto border-b border-stone-200 dark:border-stone-800">
        {tabs.map(([t, label]) => (
          <button key={t} role="tab" type="button" aria-selected={tab === t} onClick={() => router.replace(`/brain?tab=${t}`)}
            className={`shrink-0 rounded-t-lg px-3 py-2 text-sm ${tab === t ? 'border-b-2 border-lumen-500 font-medium' : 'text-stone-500'}`}>{label}</button>
        ))}
      </div>
      <div role="tabpanel">
        {tab === 'ask' && <AskTab />}
        {tab === 'knowledge' && <KnowledgeTab />}
        {tab === 'folders' && <FoldersTab categories={categories} />}
        {tab === 'tags' && <TagsTab />}
      </div>
    </div>
  );
}

export default function Page() {
  return <Suspense fallback={<Splash />}><BrainPage /></Suspense>;
}
