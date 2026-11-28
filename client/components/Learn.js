'use client';
import { dateLocale } from '@/lib/format';
import { X as XClose } from 'lucide-react';
// Phase H: the Learn page's tabs. Review (flashcards and words due today), Flashcards, Quizzes,
// Notes & to-dos, Vocabulary, "Where did I go wrong?" (a photo of your working), and Focus
// (a Pomodoro timer with daily totals). Decks, quizzes and notes are made from a chat or a file.
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { Markdown } from '@/lib/markdown';
import { isImageFile, uploadImage } from '@/lib/images';
import { Button } from './ui';

const card = 'rounded-xl border border-line bg-surface-2 p-4';
const input = 'w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm dark:border-stone-700 dark:bg-stone-950';
const empty = 'rounded-xl border border-dashed border-stone-300 p-6 text-center text-sm text-stone-500 dark:border-stone-700';
const BOX = ['new', 'day 1', 'day 3', 'day 7', 'learned'];

function useList(path, key) {
  const [items, setItems] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => api(path).then((r) => setItems(r[key])).catch((err) => setError(err.message)), [path, key]);
  useEffect(() => { load(); }, [load]);
  return { items, setItems, error, setError, load };
}

// Pick a chat or a file to make notes / flashcards / a quiz from.
export function MakeFrom({ kind, onMade }) {
  const [chats, setChats] = useState([]);
  const [docs, setDocs] = useState([]);
  const [from, setFrom] = useState('');
  const [count, setCount] = useState(kind === 'quizzes' ? 5 : 12);
  const [difficulty, setDifficulty] = useState('medium');
  const [state, setState] = useState('');
  useEffect(() => {
    api('/api/chats').then((r) => setChats(r.chats ?? [])).catch(() => {});
    api('/api/documents').then((r) => setDocs((r.documents ?? []).filter((d) => d.status === 'ready'))).catch(() => {});
  }, []);
  async function make(e) {
    e.preventDefault();
    const [type, id] = from.split(':');
    setState('making');
    try {
      const body = { [type === 'chat' ? 'chatId' : 'documentId']: id, ...(kind !== 'notes' && { count: Number(count) }), ...(kind === 'quizzes' && { difficulty }) };
      const r = await api(`/api/learn/${kind}`, { method: 'POST', body });
      setState('');
      onMade(r.note ?? r.deck ?? r.quiz);
    } catch (err) { setState(err.message); }
  }
  const what = { notes: 'notes & to-dos', decks: 'flashcards', quizzes: 'a quiz' }[kind];
  return (
    <form onSubmit={make} aria-label={`Make ${what}`} className={`${card} mb-4 space-y-2`}>
      <p className="text-sm font-medium">✨ Make {what} from…</p>
      <div className="flex flex-wrap gap-2">
        <select aria-label="Make from" required value={from} onChange={(e) => setFrom(e.target.value)} className={`${input} min-w-0 flex-1`}>
          <option value="">Choose a chat or a file</option>
          {chats.length > 0 && <optgroup label="Chats">{chats.map((c) => <option key={c.id} value={`chat:${c.id}`}>💬 {c.title}</option>)}</optgroup>}
          {docs.length > 0 && <optgroup label="Files">{docs.map((d) => <option key={d.id} value={`doc:${d.id}`}>📄 {d.name}</option>)}</optgroup>}
        </select>
        {kind !== 'notes' && (
          <select aria-label="How many" value={count} onChange={(e) => setCount(e.target.value)} className={`${input} w-auto`}>
            {(kind === 'quizzes' ? [3, 5, 10, 15] : [6, 12, 20, 30]).map((n) => <option key={n} value={n}>{n} {kind === 'quizzes' ? 'questions' : 'cards'}</option>)}
          </select>
        )}
        {kind === 'quizzes' && (
          <select aria-label="Difficulty" value={difficulty} onChange={(e) => setDifficulty(e.target.value)} className={`${input} w-auto`}>
            <option value="easy">Easy</option><option value="medium">Medium</option><option value="hard">Hard</option>
          </select>
        )}
        <Button type="submit" disabled={state === 'making' || !from}>{state === 'making' ? 'Making…' : 'Make'}</Button>
      </div>
      {state && state !== 'making' && <p role="alert" className="text-sm text-red-600">{state}</p>}
    </form>
  );
}

// ---------------------------------------------------------------------------------------------
// Review: everything due now, one at a time.

export function ReviewTab({ onReviewed }) {
  const [queue, setQueue] = useState(null);
  const [shown, setShown] = useState(false);
  const [done, setDone] = useState(0);
  const [error, setError] = useState('');
  useEffect(() => {
    api('/api/learn/review').then((r) => setQueue([...r.cards.map((c) => ({ ...c, kind: 'card' })), ...r.words.map((w) => ({ ...w, kind: 'word' }))]))
      .catch((err) => setError(err.message));
  }, []);
  if (error) return <p role="alert" className="text-sm text-red-600">{error}</p>;
  if (!queue) return <p className="text-sm text-stone-500">Loading…</p>;
  const item = queue[0];
  if (!item) return <p className={empty}>{done ? `🎉 All done: ${done} reviewed. Come back when more are due.` : 'Nothing is due right now. Make flashcards or add words, and they will show up here.'}</p>;
  async function answer(result) {
    try {
      if (item.kind === 'card') await api(`/api/learn/decks/${item.deckId}/cards/${item.id}/review`, { method: 'POST', body: { result } });
      else await api(`/api/learn/vocab/${item.id}/review`, { method: 'POST', body: { result } });
      setShown(false);
      setDone((n) => n + 1);
      // "Again" comes back at the end of today's queue.
      setQueue((q) => (result === 'again' ? [...q.slice(1), { ...item, box: 0 }] : q.slice(1)));
      onReviewed?.();
    } catch (err) { setError(err.message); }
  }
  const front = item.kind === 'card' ? item.front : item.word;
  return (
    <div className="mx-auto max-w-xl">
      <p className="mb-2 text-xs text-stone-500">{queue.length} left · {done} done{item.kind === 'card' ? ` · ${item.deck}` : ' · vocabulary'} · {BOX[item.box]}</p>
      <div aria-label="Review card" className={`${card} min-h-[12rem] text-center`}>
        <p className="text-lg font-medium">{front}</p>
        {item.kind === 'word' && item.partOfSpeech && <p className="text-xs text-stone-500">{item.partOfSpeech}</p>}
        {shown && (
          <div aria-label="Answer" className="mt-4 border-t border-stone-200 pt-4 dark:border-stone-800">
            {item.kind === 'card' ? <Markdown text={item.back} /> : (
              <>
                <p>{item.meaning}</p>
                {item.translation && <p className="mt-1 text-lumen-800 dark:text-lumen-300">{item.translation}</p>}
                {item.example && <p className="mt-1 text-sm italic text-stone-500">“{item.example}”</p>}
              </>
            )}
          </div>
        )}
      </div>
      <div className="mt-3 flex justify-center gap-2">
        {!shown ? <Button onClick={() => setShown(true)}>Show answer</Button> : (
          <>
            <Button variant="outline" onClick={() => answer('again')}>↺ Again (today)</Button>
            <Button onClick={() => answer('good')}>✓ Got it</Button>
          </>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Flashcard decks

export function DecksTab({ openId }) {
  const { items, setItems, error, setError } = useList('/api/learn/decks', 'decks');
  const [open, setOpen] = useState(null);
  useEffect(() => { if (openId) api(`/api/learn/decks/${openId}`).then((r) => setOpen(r.deck)).catch(() => {}); }, [openId]);
  async function show(d) { try { setOpen((await api(`/api/learn/decks/${d.id}`)).deck); } catch (err) { setError(err.message); } }
  async function remove(d) {
    if (!window.confirm(`Delete the deck "${d.title}"?`)) return;
    try { await api(`/api/learn/decks/${d.id}`, { method: 'DELETE' }); setItems((l) => l.filter((x) => x.id !== d.id)); if (open?.id === d.id) setOpen(null); } catch (err) { setError(err.message); }
  }
  return (
    <div>
      <MakeFrom kind="decks" onMade={(deck) => { setItems((l) => [deck, ...(l ?? [])]); setOpen(deck); }} />
      {error && <p role="alert" className="mb-2 text-sm text-red-600">{error}</p>}
      {open && (
        <section aria-label={`Deck ${open.title}`} className={`${card} mb-4`}>
          <div className="mb-2 flex items-center gap-2"><h2 className="font-semibold">🃏 {open.title}</h2>
            <span className="text-xs text-stone-500">{open.total} cards · {open.due} due · {open.learned} learned</span>
            <button type="button" aria-label="Close deck" onClick={() => setOpen(null)} className="ml-auto rounded px-2 text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800"><XClose aria-hidden className="h-4 w-4" /></button></div>
          <ol className="space-y-1.5 text-sm">{open.cards.map((c) => (
            <li key={c.id} className="rounded-lg bg-stone-50 p-2 dark:bg-stone-950"><b>{c.front}</b><span className="ml-2 text-[10px] uppercase text-stone-400">{BOX[c.box]}</span><div className="text-stone-600 dark:text-stone-400">{c.back}</div></li>
          ))}</ol>
        </section>
      )}
      {!items ? <p className="text-sm text-stone-500">Loading…</p> : items.length === 0 ? <p className={empty}>No flashcards yet.</p> : (
        <ul className="grid gap-2 sm:grid-cols-2">{items.map((d) => (
          <li key={d.id} className={`${card} flex items-start gap-2`}>
            <button type="button" onClick={() => show(d)} className="min-w-0 flex-1 text-left">
              <span className="block truncate font-medium">🃏 {d.title}</span>
              <span className="text-xs text-stone-500">{d.total} cards · {d.due} due · {d.learned} learned{d.source.name && ` · from ${d.source.name}`}</span>
            </button>
            <button type="button" aria-label={`Delete deck ${d.title}`} onClick={() => remove(d)} className="text-xs text-red-600">Delete</button>
          </li>
        ))}</ul>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Quizzes

function TakeQuiz({ quiz, onClose, onScored }) {
  const [answers, setAnswers] = useState(() => quiz.questions.map(() => null));
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  async function submit() {
    setError('');
    try {
      const r = await api(`/api/learn/quizzes/${quiz.id}/answers`, { method: 'POST', body: { answers } });
      setResult(r);
      onScored?.(r.score);
    } catch (err) { setError(err.message); }
  }
  return (
    <section aria-label={`Quiz ${quiz.title}`} className={`${card} mb-4`}>
      <div className="mb-3 flex items-center gap-2"><h2 className="font-semibold">❓ {quiz.title}</h2><span className="text-xs text-stone-500">{quiz.difficulty}</span>
        <button type="button" aria-label="Close quiz" onClick={onClose} className="ml-auto rounded px-2 text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800"><XClose aria-hidden className="h-4 w-4" /></button></div>
      {result && <p role="status" className="mb-3 rounded-lg bg-lumen-50 p-2 font-medium dark:bg-lumen-700/20">Score: {result.score}/{result.total}</p>}
      <ol className="space-y-4">{quiz.questions.map((q, i) => {
        const r = result?.results[i];
        return (
          <li key={i}>
            <fieldset>
              <legend className="mb-1 font-medium">{i + 1}. {q.q}</legend>
              {q.options.map((o, k) => (
                <label key={k} className={`flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1 text-sm ${r ? (k === r.answer ? 'bg-emerald-50 dark:bg-emerald-950/40' : k === r.chosen ? 'bg-red-50 dark:bg-red-950/40' : '') : ''}`}>
                  <input type="radio" name={`q-${quiz.id}-${i}`} disabled={Boolean(result)} checked={answers[i] === k} onChange={() => setAnswers((a) => a.map((x, j) => (j === i ? k : x)))} />
                  {o}{r && k === r.answer && ' ✓'}
                </label>
              ))}
              {r && <p className={`mt-1 text-sm ${r.correct ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'}`}>{r.correct ? 'Correct.' : 'Not quite.'} {r.explain}</p>}
            </fieldset>
          </li>
        );
      })}</ol>
      {error && <p role="alert" className="mt-2 text-sm text-red-600">{error}</p>}
      {!result && <Button className="mt-4" disabled={answers.some((a) => a === null)} onClick={submit}>Check my answers</Button>}
      {result && <Button variant="outline" className="mt-4" onClick={() => { setResult(null); setAnswers(quiz.questions.map(() => null)); }}>Try again</Button>}
    </section>
  );
}

export function QuizzesTab({ openId }) {
  const { items, setItems, error, setError } = useList('/api/learn/quizzes', 'quizzes');
  const [open, setOpen] = useState(null);
  useEffect(() => { if (openId) api(`/api/learn/quizzes/${openId}`).then((r) => setOpen(r.quiz)).catch(() => {}); }, [openId]);
  return (
    <div>
      <MakeFrom kind="quizzes" onMade={(quiz) => { setItems((l) => [quiz, ...(l ?? [])]); setOpen(quiz); }} />
      {error && <p role="alert" className="mb-2 text-sm text-red-600">{error}</p>}
      {open && <TakeQuiz key={open.id} quiz={open} onClose={() => setOpen(null)}
        onScored={(score) => setItems((l) => l?.map((q) => (q.id === open.id ? { ...q, best: Math.max(q.best, score) } : q)))} />}
      {!items ? <p className="text-sm text-stone-500">Loading…</p> : items.length === 0 ? <p className={empty}>No quizzes yet.</p> : (
        <ul className="grid gap-2 sm:grid-cols-2">{items.map((q) => (
          <li key={q.id} className={card}>
            <button type="button" onClick={() => api(`/api/learn/quizzes/${q.id}`).then((r) => setOpen(r.quiz)).catch((err) => setError(err.message))} className="w-full text-left">
              <span className="block truncate font-medium">❓ {q.title}</span>
              <span className="text-xs text-stone-500">{q.questions.length} questions · {q.difficulty}{q.best >= 0 ? ` · best ${q.best}/${q.questions.length}` : ' · not tried yet'}</span>
            </button>
          </li>
        ))}</ul>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Notes & to-dos

export function NotesTab({ openId }) {
  const { items, setItems, error, setError } = useList('/api/learn/notes', 'notes');
  const [open, setOpen] = useState(openId ?? null);
  useEffect(() => { if (openId) setOpen(openId); }, [openId]);
  async function tick(n, i, done) {
    try { const r = await api(`/api/learn/notes/${n.id}/todos/${i}`, { method: 'PATCH', body: { done } }); setItems((l) => l.map((x) => (x.id === n.id ? r.note : x))); } catch (err) { setError(err.message); }
  }
  async function remove(n) {
    if (!window.confirm(`Delete "${n.title}"?`)) return;
    try { await api(`/api/learn/notes/${n.id}`, { method: 'DELETE' }); setItems((l) => l.filter((x) => x.id !== n.id)); } catch (err) { setError(err.message); }
  }
  return (
    <div>
      <MakeFrom kind="notes" onMade={(note) => { setItems((l) => [note, ...(l ?? [])]); setOpen(note.id); }} />
      {error && <p role="alert" className="mb-2 text-sm text-red-600">{error}</p>}
      {!items ? <p className="text-sm text-stone-500">Loading…</p> : items.length === 0 ? <p className={empty}>No notes yet.</p> : (
        <ul className="space-y-2">{items.map((n) => (
          <li key={n.id} className={card} aria-label={`Notes ${n.title}`}>
            <div className="flex items-center gap-2">
              <button type="button" aria-expanded={open === n.id} onClick={() => setOpen((o) => (o === n.id ? null : n.id))} className="min-w-0 flex-1 text-left">
                <span className="font-medium">📝 {n.title}</span>
                <span className="ml-2 text-xs text-stone-500">{n.todos.filter((t) => t.done).length}/{n.todos.length} to-dos done{n.source.name && ` · from ${n.source.name}`}</span>
              </button>
              <button type="button" onClick={() => remove(n)} className="text-xs text-red-600" aria-label={`Delete notes ${n.title}`}>Delete</button>
            </div>
            {open === n.id && (
              <div className="mt-3 grid gap-4 md:grid-cols-[1fr_14rem]">
                <div className="text-sm"><Markdown text={n.content} /></div>
                {n.todos.length > 0 && (
                  <div aria-label="To-dos"><p className="mb-1 text-xs font-medium uppercase text-stone-500">To-dos</p>
                    {n.todos.map((td, i) => (
                      <label key={i} className="flex items-start gap-2 py-0.5 text-sm">
                        <input type="checkbox" className="mt-1 accent-lumen-500" checked={td.done} onChange={(e) => tick(n, i, e.target.checked)} />
                        <span className={td.done ? 'text-stone-400 line-through' : ''}>{td.text}</span>
                      </label>
                    ))}
                  </div>
                )}
              </div>
            )}
          </li>
        ))}</ul>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Vocabulary builder

export function VocabTab({ initialWord = '', initialContext = '' }) {
  const { items, setItems, error, setError } = useList('/api/learn/vocab', 'words');
  const [word, setWord] = useState(initialWord);
  const [context, setContext] = useState(initialContext);
  const [state, setState] = useState('');
  async function add(e) {
    e.preventDefault();
    setState('adding');
    setError('');
    try {
      const r = await api('/api/learn/vocab', { method: 'POST', body: { word: word.trim(), ...(context.trim() && { context: context.trim() }) } });
      setItems((l) => [r.word, ...(l ?? [])]);
      setWord(''); setContext(''); setState('');
    } catch (err) { setState(''); setError(err.message); }
  }
  async function remove(w) {
    try { await api(`/api/learn/vocab/${w.id}`, { method: 'DELETE' }); setItems((l) => l.filter((x) => x.id !== w.id)); } catch (err) { setError(err.message); }
  }
  return (
    <div>
      <form onSubmit={add} className={`${card} mb-4 space-y-2`}>
        <p className="text-sm font-medium">📒 Add a word or phrase</p>
        <div className="flex flex-wrap gap-2">
          <input aria-label="Word" required maxLength={80} value={word} onChange={(e) => setWord(e.target.value)} placeholder="e.g. ephemeral" className={`${input} w-48`} />
          <input aria-label="Where you saw it (optional)" maxLength={300} value={context} onChange={(e) => setContext(e.target.value)} placeholder="Where you saw it (optional)" className={`${input} min-w-0 flex-1`} />
          <Button type="submit" disabled={state === 'adding'}>{state === 'adding' ? 'Looking it up…' : 'Add'}</Button>
        </div>
        <p className="text-xs text-stone-500">Lumen adds the meaning, an example and a translation; words come back for review after 1, 3 and 7 days.</p>
      </form>
      {error && <p role="alert" className="mb-2 text-sm text-red-600">{error}</p>}
      {!items ? <p className="text-sm text-stone-500">Loading…</p> : items.length === 0 ? <p className={empty}>No words yet.</p> : (
        <ul aria-label="My words" className="grid gap-2 sm:grid-cols-2">{items.map((w) => (
          <li key={w.id} className={card}>
            <div className="flex items-baseline gap-2"><span className="font-semibold">{w.word}</span><span className="text-xs text-stone-500">{w.partOfSpeech} · {BOX[w.box]}</span>
              <button type="button" aria-label={`Remove ${w.word}`} onClick={() => remove(w)} className="ml-auto text-xs text-red-600">Remove</button></div>
            <p className="text-sm">{w.meaning}</p>
            {w.translation && <p className="text-sm text-lumen-800 dark:text-lumen-300">{w.translation}</p>}
            {w.example && <p className="text-xs italic text-stone-500">“{w.example}”</p>}
          </li>
        ))}</ul>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// "Where did I go wrong?"

function CheckResult({ check }) {
  return (
    <div aria-label="Solution check" className={card}>
      {check.problem && <p className="text-sm text-stone-500">Problem: {check.problem}</p>}
      <ol className="mt-2 space-y-1.5">{check.steps.map((s, i) => (
        <li key={i} className={`rounded-lg border-l-4 p-2 text-sm ${s.ok ? 'border-emerald-400 bg-emerald-50 dark:bg-emerald-950/30' : 'border-red-400 bg-red-50 dark:bg-red-950/30'}`}>
          <span className="font-mono">{s.text}</span> {s.ok ? '✓' : '✗'}{i === check.firstMistake && <b className="ml-2 text-red-700 dark:text-red-400">← first mistake</b>}
          {s.note && <p className="mt-0.5 text-stone-700 dark:text-stone-300">{s.note}</p>}
        </li>
      ))}</ol>
      {check.correctAnswer && <p className="mt-2 text-sm"><b>Correct answer:</b> {check.correctAnswer}</p>}
      {check.summary && <p className="mt-1 text-sm">{check.summary}</p>}
      {check.tip && <p className="mt-1 text-sm text-lumen-800 dark:text-lumen-300">💡 {check.tip}</p>}
    </div>
  );
}

export function CheckTab() {
  const { items, setItems, error, setError } = useList('/api/learn/checks', 'checks');
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState('');
  const [question, setQuestion] = useState('');
  const [state, setState] = useState('');
  const [latest, setLatest] = useState(null);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);
  function choose(f) {
    if (!f) return;
    if (!isImageFile(f)) { setError('Choose a photo (PNG, JPEG, WebP or GIF)'); return; }
    setError(''); setFile(f); setPreview(URL.createObjectURL(f)); setLatest(null);
  }
  async function check(e) {
    e.preventDefault();
    setState('checking');
    setError('');
    try {
      const up = await uploadImage(file);
      const r = await api('/api/learn/check-solution', { method: 'POST', body: { imageId: up.id, ...(question.trim() && { question: question.trim() }) } });
      setLatest(r.check);
      setItems((l) => [r.check, ...(l ?? [])]);
    } catch (err) { setError(err.message); }
    setState('');
  }
  return (
    <div>
      <form onSubmit={check} className={`${card} mb-4 space-y-2`}>
        <p className="text-sm font-medium">📸 Show me where I went wrong</p>
        <p className="text-xs text-stone-500">Take a clear photo of your working. Lumen checks it line by line and shows the first mistake. The photo is deleted after checking.</p>
        <input aria-label="Photo of your working" type="file" accept="image/*" capture="environment" onChange={(e) => choose(e.target.files?.[0])} className="text-sm" />
        {preview && <img src={preview} alt="Your working" className="max-h-64 rounded-lg border border-stone-200 dark:border-stone-700" />}
        <input aria-label="The question (optional)" maxLength={800} value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="The question (optional), e.g. Solve 2x + 3 = 11" className={input} />
        <Button type="submit" disabled={!file || state === 'checking'}>{state === 'checking' ? 'Checking your working…' : 'Check my working'}</Button>
      </form>
      {error && <p role="alert" className="mb-2 text-sm text-red-600">{error}</p>}
      {latest && <div className="mb-4"><CheckResult check={latest} /></div>}
      {items?.filter((c) => c.id !== latest?.id).length > 0 && (
        <details><summary className="cursor-pointer text-sm text-stone-500">Earlier checks</summary>
          <div className="mt-2 space-y-2">{items.filter((c) => c.id !== latest?.id).map((c) => <CheckResult key={c.id} check={c} />)}</div></details>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Focus: a Pomodoro timer. Finished focus blocks are saved; breaks are not.

function beep() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const o = ctx.createOscillator(); const g = ctx.createGain();
    o.connect(g); g.connect(ctx.destination); o.frequency.value = 880; g.gain.value = 0.15;
    o.start(); o.stop(ctx.currentTime + 0.4);
  } catch { /* no audio */ }
}

export function FocusTab({ onSaved }) {
  const [focusMin, setFocusMin] = useState(25);
  const [breakMin, setBreakMin] = useState(5);
  const [label, setLabel] = useState('');
  const [phase, setPhase] = useState('focus');
  const [left, setLeft] = useState(25 * 60);
  const [running, setRunning] = useState(false);
  const [stats, setStats] = useState(null);
  const [error, setError] = useState('');
  const endAt = useRef(null);
  const loadStats = useCallback(() => api('/api/learn/focus').then(setStats).catch(() => {}), []);
  useEffect(() => { loadStats(); }, [loadStats]);
  useEffect(() => { if (!running) setLeft((phase === 'focus' ? focusMin : breakMin) * 60); }, [focusMin, breakMin, phase]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!running) return undefined;
    const id = setInterval(async () => {
      const s = Math.max(0, Math.round((endAt.current - Date.now()) / 1000));
      setLeft(s);
      if (s > 0) return;
      clearInterval(id);
      setRunning(false);
      beep();
      const finished = phase;
      try { if (Notification?.permission === 'granted') new Notification(finished === 'focus' ? '⏰ Focus block done — take a break' : '☕ Break over — back to it'); } catch { /* no notifications */ }
      if (finished === 'focus') {
        try { await api('/api/learn/focus', { method: 'POST', body: { minutes: focusMin, ...(label.trim() && { label: label.trim() }) } }); loadStats(); onSaved?.(); } catch (err) { setError(err.message); }
      }
      setPhase(finished === 'focus' ? 'break' : 'focus');
    }, 250);
    return () => clearInterval(id);
  }, [running, phase, focusMin, label, loadStats, onSaved]);
  const start = () => {
    endAt.current = Date.now() + left * 1000;
    setRunning(true);
    try { if (typeof Notification !== 'undefined' && Notification.permission === 'default') Notification.requestPermission(); } catch { /* ignore */ }
  };
  const mm = String(Math.floor(left / 60)).padStart(2, '0');
  const ss = String(left % 60).padStart(2, '0');
  const max = Math.max(1, ...(stats?.week ?? []).map((d) => d.minutes));
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <div className={`${card} text-center`}>
        <p className="text-sm font-medium">{phase === 'focus' ? '🎯 Focus' : '☕ Break'}</p>
        <p aria-label="Time left" className="my-3 font-mono text-6xl tabular-nums">{mm}:{ss}</p>
        <div className="flex justify-center gap-2">
          {running ? <Button variant="outline" onClick={() => setRunning(false)}>Pause</Button> : <Button onClick={start}>{left < (phase === 'focus' ? focusMin : breakMin) * 60 ? 'Resume' : 'Start'}</Button>}
          <Button variant="ghost" onClick={() => { setRunning(false); setPhase('focus'); setLeft(focusMin * 60); }}>Reset</Button>
        </div>
        <div className="mt-4 flex flex-wrap justify-center gap-2 text-sm">
          <label>Focus <input aria-label="Focus minutes" type="number" min={1} max={180} disabled={running} value={focusMin} onChange={(e) => setFocusMin(Math.max(1, Math.min(180, Number(e.target.value) || 1)))} className="w-16 rounded border border-stone-300 px-1 dark:border-stone-700 dark:bg-stone-950" /> min</label>
          <label>Break <input aria-label="Break minutes" type="number" min={1} max={60} disabled={running} value={breakMin} onChange={(e) => setBreakMin(Math.max(1, Math.min(60, Number(e.target.value) || 1)))} className="w-16 rounded border border-stone-300 px-1 dark:border-stone-700 dark:bg-stone-950" /> min</label>
        </div>
        <input aria-label="What are you working on?" maxLength={80} value={label} onChange={(e) => setLabel(e.target.value)} placeholder="What are you working on?" className={`${input} mt-3`} />
        {error && <p role="alert" className="mt-2 text-sm text-red-600">{error}</p>}
      </div>
      <div className={card} aria-label="Focus stats">
        <p className="text-sm font-medium">Today: {stats?.today.minutes ?? 0} min in {stats?.today.sessions ?? 0} session{stats?.today.sessions === 1 ? '' : 's'}</p>
        <p className="text-sm text-stone-500">🔥 Streak: {stats?.streak ?? 0} day{stats?.streak === 1 ? '' : 's'}</p>
        <div className="mt-4 flex h-32 items-end gap-2" role="img" aria-label="Minutes per day this week">
          {(stats?.week ?? []).map((d) => (
            <div key={d.day} className="flex flex-1 flex-col items-center gap-1">
              <div className="w-full rounded-t bg-lumen-400" style={{ height: `${(d.minutes / max) * 100}%`, minHeight: d.minutes ? 4 : 0 }} title={`${d.day}: ${d.minutes} min`} />
              <span className="text-[10px] text-stone-500">{new Date(`${d.day}T00:00:00`).toLocaleDateString(dateLocale(), { weekday: 'short' })}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
