'use client';
import { dateLocale } from '@/lib/format';
// 🧠 Second brain: ask my past chats (by meaning), my knowledge base, smart folders, tag colours.
// ?tab=<name> opens a tab directly.
import { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import FeatureShell from '@/components/FeatureShell';
import { useRouter, useSearchParams } from 'next/navigation';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useSite } from '@/lib/site';
import { Markdown } from '@/lib/markdown';
import { TAG_COLORS } from '@/lib/categories';
import { FolderSearch, Library, Link2, MessageSquareText, NotebookPen, Scissors, Search } from 'lucide-react';
import { Button, Splash } from '@/components/ui';
import { ExampleCard, Examples, Panel, PromptChips, Segmented, StageEmpty, ToolLayout, field, fieldLabel, muted, tile, tileGrid } from '@/components/ToolKit';

const card = 'rounded-2xl border border-line bg-surface-2 p-5 shadow-xs';
// Examples (shown under an "Examples" label or as chips that fill the box; never saved by themselves).
const ASK_IDEAS = ['What did Lumen say about my resume?', 'The recipe I asked for last month', 'How do closures work in JavaScript?'];
const FOLDER_IDEAS = [['💻', 'JavaScript and web development', 'Coding'], ['🎓', 'Exam preparation and revision', 'Exams'], ['🍲', 'Recipes and cooking', 'Food']];
const KNOWLEDGE_SAMPLES = [
  ['📝', 'Class timetable', 'Mon/Wed: Physics 9–10, Maths 11–12. Fri: lab 2–4.'],
  ['✂️', 'Wi-Fi at the office', 'Network LumenNet; ask IT for the guest password.'],
  ['🔗', 'Leave policy', 'A saved page: Lumen reads it once and answers from it later.'],
];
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
  const controls = (
    <Panel as="form" onSubmit={search} title="Ask your past chats" Icon={MessageSquareText}>
      <div className="space-y-4">
        <textarea id="brain-q" aria-label="Ask your past chats" required minLength={2} maxLength={500} rows={3} value={q} onChange={(e) => setQ(e.target.value)} placeholder="e.g. What did Lumen say about my resume?" className={`${field} resize-none`} />
        <PromptChips prompts={ASK_IDEAS} onPick={setQ} />
        <div>
          <label className={fieldLabel} htmlFor="brain-when">When</label>
          <select id="brain-when" aria-label="When" value={days} onChange={(e) => setDays(e.target.value)} className={field}>
            <option value="">Any time</option><option value="7">Last 7 days</option><option value="30">Last 30 days</option><option value="365">Last year</option>
          </select>
        </div>
        <Button type="submit" size="lg" className="w-full" disabled={busy === 'search'}>{busy === 'search' ? 'Searching…' : 'Search'}</Button>
        <p className={muted}>Finds your earlier questions by meaning (in any language), not just matching words.
          {status && <> {status.indexed} of {status.questions} questions searchable.</>}
          {behind && <> <button type="button" onClick={index} disabled={busy === 'index'} className="text-lumen-700 underline dark:text-lumen-300">{busy === 'index' ? 'Working…' : 'Make older ones searchable'}</button></>}
        </p>
      </div>
    </Panel>
  );
  return (
    <ToolLayout controls={controls}>
      {msg && <p role="status" className="text-sm text-ink-2">{msg}</p>}
      {!results ? (
        <StageEmpty Icon={MessageSquareText} title="Your past questions will appear here" body="Ask the way you remember it. Lumen finds the questions you asked before, even in other words or another language, and can write one answer from them." />
      ) : results.length === 0 ? <p className="empty-state">Nothing close enough in your chats.</p> : (
        <section aria-label="Search results" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-ink">{results.length} past question(s)</h2>
            <Button variant="outline" onClick={write} disabled={busy === 'answer'}>{busy === 'answer' ? 'Writing…' : '✨ Write one answer from these'}</Button>
          </div>
          {answer?.answer && (
            <div role="region" aria-label="Answer from your chats" className="rounded-2xl border border-lumen-500/30 bg-surface-2 p-5 shadow-sm">
              <div className="text-sm"><Markdown text={answer.answer} /></div>
              <ol className="mt-3 list-decimal space-y-0.5 pl-5 text-xs text-ink-3">
                {answer.sources.map((s) => <li key={s.messageId}><Link href={chatLink(s.chatId, s.messageId)} className="underline">{s.chatTitle}</Link> · {date(s.at)}</li>)}
              </ol>
            </div>
          )}
          <ul className="space-y-2" data-private aria-label="Past questions">
            {results.map((r) => (
              <li key={r.messageId} className={tile}>
                <div className="flex flex-wrap items-baseline gap-2 text-xs text-ink-3">
                  <Link href={chatLink(r.chatId, r.messageId)} className="font-medium text-lumen-700 hover:underline dark:text-lumen-300">{r.chatTitle}</Link>
                  <span>{date(r.at)}</span><span className="ml-auto">match {Math.round(r.score * 100)}%</span>
                </div>
                <p className="mt-1 text-sm font-medium text-ink">“{r.question}”</p>
                {r.answer && <p className="mt-1 text-sm text-ink-2">{r.answer}</p>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </ToolLayout>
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
  const controls = (
    <Panel as="form" onSubmit={add} aria-label="Add to knowledge base" title="Add to your knowledge base" Icon={Library}>
      <div className="space-y-4">
        <Segmented label="Kind" value={form.kind} onChange={(v) => setForm({ ...form, kind: v })} options={[['note', 'Note', NotebookPen], ['snippet', 'Snippet', Scissors], ['link', 'Link', Link2]]} />
        {form.kind === 'link'
          ? <input required type="url" value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} placeholder="https://…" aria-label="Link" className={field} />
          : <input required maxLength={120} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Title" aria-label="Title" className={field} />}
        {form.kind !== 'link' && <textarea required rows={6} maxLength={8000} value={form.text} onChange={(e) => setForm({ ...form, text: e.target.value })} placeholder={form.kind === 'snippet' ? 'Paste the snippet' : 'Write the note'} aria-label="Text" className={field} />}
        <input value={form.tags} onChange={(e) => setForm({ ...form, tags: e.target.value })} placeholder="Tags, comma separated (optional)" aria-label="Tags" className={field} />
        <Button type="submit" size="lg" className="w-full" disabled={busy}>{busy ? 'Saving…' : 'Save'}</Button>
        <p className={muted}>Lumen uses the most relevant items when it answers you (you can switch any item off), and says so in “Why did it say that?”. Links: the page is read once when saved.</p>
      </div>
    </Panel>
  );
  return (
    <ToolLayout controls={controls}>
      {msg && <p role="status" className="text-sm text-ink-2">{msg}</p>}
      <div className="relative">
        <Search aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-3" />
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search your knowledge base…" aria-label="Search knowledge" className={`${field} pl-10`} />
      </div>
      {!items ? <p className={muted}>Loading…</p> : !items.length ? (
        q ? <p className="empty-state compact">Nothing matches “{q}”.</p>
          : <StageEmpty Icon={Library} title="Nothing saved yet." body="Save notes, snippets and links you want Lumen to know: your class timetable, a recipe, your company's leave policy. It uses them when they help." />
      ) : (
        <ul className={tileGrid} data-private aria-label="Knowledge items">
          {items.map((it) => (
            <li key={it.id} className={`${tile} flex flex-col`}>
              <div className="flex items-start gap-2">
                <span aria-hidden>{{ note: '📝', snippet: '✂️', link: '🔗' }[it.kind]}</span>
                <span className="min-w-0 flex-1 font-medium text-ink">{it.title}</span>
                <Button variant="ghost" size="xs" className="text-danger" onClick={() => remove(it)} aria-label={`Delete ${it.title}`}>Delete</Button>
              </div>
              {it.url && <a href={it.url} target="_blank" rel="noreferrer" className="block truncate text-xs text-lumen-700 underline dark:text-lumen-300">{it.url}</a>}
              {it.text && <p className="mt-1 line-clamp-5 whitespace-pre-wrap text-sm text-ink-2">{it.text.length > 400 ? `${it.text.slice(0, 400)}…` : it.text}</p>}
              <div className="mt-auto flex flex-wrap items-center gap-1.5 pt-3">
                {it.tags.map((t) => <span key={t} className="rounded-full bg-ink/[0.06] px-2 text-xs text-ink-2">#{t}</span>)}
                <label className="ml-auto flex items-center gap-1.5 text-xs text-ink-2"><input type="checkbox" className="accent-lumen-500" checked={it.useInAnswers} onChange={() => toggle(it)} aria-label={`Use ${it.title} in answers`} />Use in answers</label>
              </div>
            </li>
          ))}
        </ul>
      )}
      {items !== null && !q && (
        <Examples title="Things people save">
          <div className={tileGrid}>
            {KNOWLEDGE_SAMPLES.map(([icon, title, text]) => (
              <ExampleCard key={title}><p className="font-medium text-ink">{icon} {title}</p><p className="mt-1 text-ink-2">{text}</p></ExampleCard>
            ))}
          </div>
        </Examples>
      )}
    </ToolLayout>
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
  const controls = (
    <Panel as="form" onSubmit={create} aria-label="New smart folder" title="New smart folder" Icon={FolderSearch}>
      <div className="space-y-4">
        <div className="flex gap-2">
          <input maxLength={8} value={form.emoji} onChange={(e) => setForm({ ...form, emoji: e.target.value })} aria-label="Folder emoji" className={`${field} w-16 text-center`} />
          <input required maxLength={60} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Folder name, e.g. JavaScript" aria-label="Folder name" className={field} />
        </div>
        <div>
          <label className={fieldLabel} htmlFor="folder-about">Chats about (by meaning)</label>
          <input id="folder-about" maxLength={200} value={form.query} onChange={(e) => setForm({ ...form, query: e.target.value })} placeholder="e.g. JavaScript and web development" aria-label="Chats about" className={field} />
        </div>
        <PromptChips label="Ideas" prompts={FOLDER_IDEAS.map(([, q]) => q)} onPick={(q) => { const [emoji, , name] = FOLDER_IDEAS.find(([, x]) => x === q); setForm({ ...form, emoji, name, query: q }); }} />
        <div className="grid grid-cols-2 gap-3">
          <input value={form.tags} onChange={(e) => setForm({ ...form, tags: e.target.value })} placeholder="and/or tags" aria-label="Folder tags" className={field} />
          <select aria-label="Folder category" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className={field}>
            <option value="">Any category</option>{categories.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </div>
        <Button type="submit" size="lg" className="w-full">Create folder</Button>
        <p className={muted}>Folders fill themselves: new chats on the topic show up without moving anything.</p>
      </div>
    </Panel>
  );
  return (
    <ToolLayout controls={controls}>
      {msg && <p role="status" className="text-sm text-ink-2">{msg}</p>}
      {!folders ? <p className={muted}>Loading…</p> : !folders.length ? (
        <StageEmpty Icon={FolderSearch} title="No smart folders yet." body="Describe a topic and Lumen gathers every chat about it, old and new, without you moving anything." />
      ) : (
        <ul className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(300px,1fr))]">
          {folders.map((f) => (
            <li key={f.id} className={`${tile} ${open === f.id ? 'col-span-full' : ''}`}>
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" onClick={() => setOpen(open === f.id ? null : f.id)} aria-expanded={open === f.id} className="font-medium text-ink hover:underline">{f.emoji} {f.name}</button>
                <Button variant="ghost" size="xs" className="ml-auto text-danger" onClick={() => remove(f)} aria-label={`Delete folder ${f.name}`}>Delete</Button>
                <span className="basis-full text-xs text-ink-3">{[f.query && `about “${f.query}”`, f.tags.length && f.tags.map((t) => `#${t}`).join(' '), f.category].filter(Boolean).join(' · ')}</span>
              </div>
              {open === f.id && (!inside ? <p className="mt-2 text-xs text-ink-3">Loading…</p> : !inside.length ? <p className="mt-2 text-xs text-ink-3">No chats match yet.</p> : (
                <ul className="mt-3 grid gap-1.5 text-sm sm:grid-cols-2" aria-label={`Chats in ${f.name}`} data-private>
                  {inside.map((c) => <li key={c.id} className="rounded-lg border border-line bg-surface-1 px-3 py-2"><Link href={chatLink(c.id)} className="text-ink hover:underline">{c.title}</Link> <span className="text-xs text-ink-3">{date(c.lastMessageAt)}</span></li>)}
                </ul>
              ))}
            </li>
          ))}
        </ul>
      )}
    </ToolLayout>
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
    <div className="grid items-start gap-4 2xl:grid-cols-2">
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
    <FeatureShell area="brain" tabs={tabs} tab={tab} onTab={(t) => router.replace(`/brain?tab=${t}`)} tabsLabel="Second brain" tool={['ask', 'knowledge', 'folders']}
      off={<p className="empty-state">These tools are switched off on this site.</p>}>
      {tab === 'ask' && <AskTab />}
      {tab === 'knowledge' && <KnowledgeTab />}
      {tab === 'folders' && <FoldersTab categories={categories} />}
      {tab === 'tags' && <TagsTab />}
    </FeatureShell>
  );
}

export default function Page() {
  return <Suspense fallback={<Splash />}><BrainPage /></Suspense>;
}
