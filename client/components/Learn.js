'use client';
import { dateLocale } from '@/lib/format';
import { BookA, Layers, ListChecks, NotebookPen, ScanSearch, Sparkles, Timer, X as XClose } from 'lucide-react';
import { ExampleCard, Examples, Panel, PromptChips, SectionHead, StageEmpty, ToolLayout, field, fieldLabel, muted, tile, tileGrid } from './ToolKit';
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
const empty = 'empty-state';
const BOX = ['new', 'day 1', 'day 3', 'day 7', 'learned'];

// Examples (always shown under an "Examples" label, never saved or mixed with the person's own).
const SAMPLE_CARDS = [
  ['What is evaporation?', 'Water turning into vapour when the sun heats it.'],
  ['What makes clouds?', 'Water vapour cooling into tiny drops: condensation.'],
  ['Name two kinds of precipitation.', 'Rain and hail (also snow and sleet).'],
];
const SAMPLE_QUESTION = {
  q: 'Which step turns water vapour back into droplets?',
  options: ['Evaporation', 'Condensation', 'Transpiration', 'Run-off'], answer: 1,
  explain: 'Condensation: cooling vapour forms the tiny drops that make clouds.',
};
const SAMPLE_NOTE = {
  points: ['The sun heats water in seas and rivers; it evaporates.', 'Vapour rises, cools and condenses into clouds.', 'Drops grow heavy and fall as rain, snow or hail.', 'Water runs off into rivers or soaks into the ground.'],
  todos: ['Draw the water cycle diagram', 'Learn the four key words', 'Try the quiz on Friday'],
};
const WORD_IDEAS = ['ephemeral', 'serendipity', 'meticulous', 'resilient', 'ubiquitous'];
const SAMPLE_WORDS = [
  { word: 'ephemeral', pos: 'adjective', meaning: 'Lasting a very short time.', translation: 'ক্ষণস্থায়ী', example: 'The beauty of the monsoon rainbow was ephemeral.' },
  { word: 'meticulous', pos: 'adjective', meaning: 'Very careful about every small detail.', translation: 'অতি যত্নশীল', example: 'She kept meticulous notes for every class.' },
];
const SAMPLE_CHECK = {
  problem: 'Solve 2x + 3 = 11',
  steps: [{ text: '2x + 3 = 11', ok: true }, { text: '2x = 11 + 3', ok: false, note: 'Moving +3 across makes it −3: 2x = 11 − 3.' }, { text: 'x = 7', ok: false }],
  firstMistake: 1, correctAnswer: 'x = 4', summary: 'One sign slip; the method was right.', tip: 'When a number crosses the = sign, flip its sign.',
};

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
  const MakeIcon = { notes: NotebookPen, decks: Layers, quizzes: ListChecks }[kind];
  const nothing = chats.length === 0 && docs.length === 0;
  return (
    <Panel as="form" onSubmit={make} aria-label={`Make ${what}`} title={`Make ${what}`} Icon={MakeIcon}>
      <div className="space-y-4">
        <div>
          <label className={fieldLabel} htmlFor={`make-from-${kind}`}>From</label>
          <select id={`make-from-${kind}`} aria-label="Make from" required value={from} onChange={(e) => setFrom(e.target.value)} className={field}>
            <option value="">Choose a chat or a file</option>
            {chats.length > 0 && <optgroup label="Chats">{chats.map((c) => <option key={c.id} value={`chat:${c.id}`}>💬 {c.title}</option>)}</optgroup>}
            {docs.length > 0 && <optgroup label="Files">{docs.map((d) => <option key={d.id} value={`doc:${d.id}`}>📄 {d.name}</option>)}</optgroup>}
          </select>
          {nothing && <p className={`${muted} mt-1.5`}>No chats or files yet. Chat about a topic first, or add a PDF in Second brain.</p>}
        </div>
        {kind !== 'notes' && (
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={fieldLabel} htmlFor={`make-count-${kind}`}>Size</label>
              <select id={`make-count-${kind}`} aria-label="How many" value={count} onChange={(e) => setCount(e.target.value)} className={field}>
                {(kind === 'quizzes' ? [3, 5, 10, 15] : [6, 12, 20, 30]).map((n) => <option key={n} value={n}>{n} {kind === 'quizzes' ? 'questions' : 'cards'}</option>)}
              </select>
            </div>
            {kind === 'quizzes' && (
              <div>
                <label className={fieldLabel} htmlFor="make-difficulty">Level</label>
                <select id="make-difficulty" aria-label="Difficulty" value={difficulty} onChange={(e) => setDifficulty(e.target.value)} className={field}>
                  <option value="easy">Easy</option><option value="medium">Medium</option><option value="hard">Hard</option>
                </select>
              </div>
            )}
          </div>
        )}
        <Button type="submit" size="lg" className="w-full" disabled={state === 'making' || !from}>
          <Sparkles aria-hidden className="h-4 w-4" />{state === 'making' ? 'Making…' : 'Make'}
        </Button>
        {state && state !== 'making' && <p role="alert" className="text-sm text-danger">{state}</p>}
      </div>
    </Panel>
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
    <ToolLayout controls={<MakeFrom kind="decks" onMade={(deck) => { setItems((l) => [deck, ...(l ?? [])]); setOpen(deck); }} />}>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      {open && (
        <section aria-label={`Deck ${open.title}`} className="rounded-2xl border border-line bg-surface-2 p-5 shadow-xs">
          <div className="mb-3 flex items-center gap-2"><h2 className="font-semibold text-ink">🃏 {open.title}</h2>
            <span className="text-xs text-ink-3">{open.total} cards · {open.due} due · {open.learned} learned</span>
            <button type="button" aria-label="Close deck" onClick={() => setOpen(null)} className="ml-auto rounded-md p-1 text-ink-3 hover:bg-surface-3 hover:text-ink"><XClose aria-hidden className="h-4 w-4" /></button></div>
          <ol className="grid gap-2 text-sm [grid-template-columns:repeat(auto-fill,minmax(240px,1fr))]">{open.cards.map((c) => (
            <li key={c.id} className="rounded-xl border border-line bg-surface-1 p-3"><b className="text-ink">{c.front}</b><span className="ml-2 text-[10px] uppercase text-ink-3">{BOX[c.box]}</span><div className="mt-1 text-ink-2">{c.back}</div></li>
          ))}</ol>
        </section>
      )}
      {!items ? <p className={muted}>Loading…</p> : items.length === 0 ? (
        <StageEmpty Icon={Layers} title="Your flashcards will appear here" body="Pick a chat or a file on the left. Lumen writes the cards, then brings each one back after 1, 3 and 7 days." />
      ) : (
        <section aria-label="Your decks">
          <SectionHead title="Your decks" count={items.length} />
          <ul className={tileGrid}>{items.map((d) => (
            <li key={d.id} className={`${tile} flex items-start gap-2`}>
              <button type="button" onClick={() => show(d)} className="min-w-0 flex-1 text-left">
                <span className="block truncate font-medium text-ink">🃏 {d.title}</span>
                <span className="text-xs text-ink-3">{d.total} cards · {d.due} due · {d.learned} learned{d.source.name && ` · from ${d.source.name}`}</span>
              </button>
              <button type="button" aria-label={`Delete deck ${d.title}`} onClick={() => remove(d)} className="text-xs text-danger hover:underline">Delete</button>
            </li>
          ))}</ul>
        </section>
      )}
      {items !== null && (
        <Examples title="A sample deck" note="Made from a chat about the water cycle.">
          <div className={tileGrid}>
            {SAMPLE_CARDS.map(([front, back]) => (
              <ExampleCard key={front}><b className="text-ink">{front}</b><p className="mt-1 text-ink-2">{back}</p></ExampleCard>
            ))}
          </div>
        </Examples>
      )}
    </ToolLayout>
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
    <section aria-label={`Quiz ${quiz.title}`} className="rounded-2xl border border-line bg-surface-2 p-5 shadow-xs">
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
    <ToolLayout controls={<MakeFrom kind="quizzes" onMade={(quiz) => { setItems((l) => [quiz, ...(l ?? [])]); setOpen(quiz); }} />}>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      {open && <TakeQuiz key={open.id} quiz={open} onClose={() => setOpen(null)}
        onScored={(score) => setItems((l) => l?.map((q) => (q.id === open.id ? { ...q, best: Math.max(q.best, score) } : q)))} />}
      {!items ? <p className={muted}>Loading…</p> : items.length === 0 ? (
        !open && <StageEmpty Icon={ListChecks} title="Your quizzes will appear here" body="Pick a chat or a file on the left. Every question has four choices, and wrong answers come with a short explanation." />
      ) : (
        <section aria-label="Your quizzes">
          <SectionHead title="Your quizzes" count={items.length} />
          <ul className={tileGrid}>{items.map((q) => (
            <li key={q.id} className={tile}>
              <button type="button" onClick={() => api(`/api/learn/quizzes/${q.id}`).then((r) => setOpen(r.quiz)).catch((err) => setError(err.message))} className="w-full text-left">
                <span className="block truncate font-medium text-ink">❓ {q.title}</span>
                <span className="text-xs text-ink-3">{q.questions.length} questions · {q.difficulty}{q.best >= 0 ? ` · best ${q.best}/${q.questions.length}` : ' · not tried yet'}</span>
              </button>
            </li>
          ))}</ul>
        </section>
      )}
      {items !== null && !open && (
        <Examples title="A sample question" note="From a 5-question quiz on the water cycle.">
          <ExampleCard>
            <p className="font-medium text-ink">{SAMPLE_QUESTION.q}</p>
            <ul className="mt-2 grid gap-1.5 sm:grid-cols-2">{SAMPLE_QUESTION.options.map((o, i) => (
              <li key={o} className={`rounded-lg border px-3 py-1.5 ${i === SAMPLE_QUESTION.answer ? 'border-success/40 bg-success/10 text-ink' : 'border-line text-ink-2'}`}>{o}{i === SAMPLE_QUESTION.answer && ' ✓'}</li>
            ))}</ul>
            <p className="mt-2 text-xs text-ink-3">{SAMPLE_QUESTION.explain}</p>
          </ExampleCard>
        </Examples>
      )}
    </ToolLayout>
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
    <ToolLayout controls={<MakeFrom kind="notes" onMade={(note) => { setItems((l) => [note, ...(l ?? [])]); setOpen(note.id); }} />}>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      {!items ? <p className={muted}>Loading…</p> : items.length === 0 ? (
        <StageEmpty Icon={NotebookPen} title="Your notes will appear here" body="Pick a long chat or a file on the left. You get clean study notes and a to-do list you can tick off." />
      ) : (
        <section aria-label="Your notes">
        <SectionHead title="Your notes" count={items.length} />
        <ul className="space-y-3">{items.map((n) => (
          <li key={n.id} className="rounded-2xl border border-line bg-surface-2 p-4 shadow-xs" aria-label={`Notes ${n.title}`}>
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
        </section>
      )}
      {items !== null && (
        <Examples title="Sample notes" note="From a chat about the water cycle.">
          <ExampleCard className="grid gap-4 md:grid-cols-[1fr_15rem]">
            <div>
              <p className="font-medium text-ink">Water cycle</p>
              <ul className="mt-1.5 list-disc space-y-1 pl-5 text-ink-2">{SAMPLE_NOTE.points.map((p) => <li key={p}>{p}</li>)}</ul>
            </div>
            <div>
              <p className="text-2xs font-semibold uppercase tracking-wider text-ink-3">To-dos</p>
              <ul className="mt-1.5 space-y-1 text-ink-2">{SAMPLE_NOTE.todos.map((t) => <li key={t}>☐ {t}</li>)}</ul>
            </div>
          </ExampleCard>
        </Examples>
      )}
    </ToolLayout>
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
  const controls = (
    <Panel as="form" onSubmit={add} title="Add a word or phrase" Icon={BookA}>
      <div className="space-y-4">
        <div>
          <label className={fieldLabel} htmlFor="vocab-word">Word</label>
          <input id="vocab-word" aria-label="Word" required maxLength={80} value={word} onChange={(e) => setWord(e.target.value)} placeholder="e.g. ephemeral" className={field} />
        </div>
        <div>
          <label className={fieldLabel} htmlFor="vocab-context">Where you saw it (optional)</label>
          <textarea id="vocab-context" aria-label="Where you saw it (optional)" rows={2} maxLength={300} value={context} onChange={(e) => setContext(e.target.value)} placeholder="A sentence from a book, a headline…" className={`${field} resize-none`} />
        </div>
        <PromptChips label="Try a word" prompts={WORD_IDEAS} onPick={setWord} disabled={state === 'adding'} />
        <Button type="submit" size="lg" className="w-full" disabled={state === 'adding'}>{state === 'adding' ? 'Looking it up…' : 'Add'}</Button>
        <p className={muted}>Lumen adds the meaning, an example and a translation; words come back for review after 1, 3 and 7 days.</p>
      </div>
    </Panel>
  );
  return (
    <ToolLayout controls={controls}>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      {!items ? <p className={muted}>Loading…</p> : items.length === 0 ? (
        <StageEmpty Icon={BookA} title="Your words will appear here" body="Add a word you met today. Each one gets a plain meaning, an example and a translation into your language." />
      ) : (
        <section aria-label="Your words list">
          <SectionHead title="Your words" count={items.length} />
          <ul aria-label="My words" className={tileGrid}>{items.map((w) => (
            <li key={w.id} className={tile}>
              <div className="flex items-baseline gap-2"><span className="font-semibold text-ink">{w.word}</span><span className="text-xs text-ink-3">{w.partOfSpeech} · {BOX[w.box]}</span>
                <button type="button" aria-label={`Remove ${w.word}`} onClick={() => remove(w)} className="ml-auto text-xs text-danger hover:underline">Remove</button></div>
              <p className="mt-1 text-sm text-ink-2">{w.meaning}</p>
              {w.translation && <p className="text-sm text-lumen-700 dark:text-lumen-300">{w.translation}</p>}
              {w.example && <p className="mt-1 text-xs italic text-ink-3">“{w.example}”</p>}
            </li>
          ))}</ul>
        </section>
      )}
      {items !== null && (
        <Examples title="What a saved word looks like">
          <div className={tileGrid}>
            {SAMPLE_WORDS.map((w) => (
              <ExampleCard key={w.word}>
                <div className="flex items-baseline gap-2"><span className="font-semibold text-ink">{w.word}</span><span className="text-xs text-ink-3">{w.pos}</span></div>
                <p className="mt-1 text-ink-2">{w.meaning}</p>
                <p className="text-lumen-700 dark:text-lumen-300">{w.translation}</p>
                <p className="mt-1 text-xs italic text-ink-3">“{w.example}”</p>
              </ExampleCard>
            ))}
          </div>
        </Examples>
      )}
    </ToolLayout>
  );
}

// ---------------------------------------------------------------------------------------------
// "Where did I go wrong?"

// plain: inside an example card (no frame of its own, and not labelled as a real check).
function CheckResult({ check, plain = false }) {
  return (
    <div aria-label={plain ? undefined : 'Solution check'} className={plain ? '' : 'rounded-2xl border border-line bg-surface-2 p-5 shadow-xs'}>
      {check.problem && <p className="text-sm text-ink-3">Problem: {check.problem}</p>}
      <ol className="mt-2 space-y-1.5">{check.steps.map((s, i) => (
        <li key={i} className={`rounded-lg border-l-4 p-2 text-sm text-ink ${s.ok ? 'border-success bg-success/10' : 'border-danger bg-danger/10'}`}>
          <span className="font-mono">{s.text}</span> {s.ok ? '✓' : '✗'}{i === check.firstMistake && <b className="ml-2 text-danger">← first mistake</b>}
          {s.note && <p className="mt-0.5 text-ink-2">{s.note}</p>}
        </li>
      ))}</ol>
      {check.correctAnswer && <p className="mt-3 text-sm text-ink"><b>Correct answer:</b> {check.correctAnswer}</p>}
      {check.summary && <p className="mt-1 text-sm text-ink-2">{check.summary}</p>}
      {check.tip && <p className="mt-1 text-sm text-lumen-700 dark:text-lumen-300">💡 {check.tip}</p>}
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
  const controls = (
    <Panel as="form" onSubmit={check} title="Show me where I went wrong" Icon={ScanSearch}>
      <div className="space-y-4">
        <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-line-strong bg-surface-1 px-4 py-6 text-center text-sm text-ink-2 transition hover:border-lumen-500/50 focus-within:shadow-ring">
          {preview ? <img src={preview} alt="Your working" className="max-h-56 rounded-lg border border-line" /> : <ScanSearch aria-hidden className="h-6 w-6 text-ink-3" />}
          <span>{preview ? 'Choose another photo' : 'Take or choose a photo of your working'}</span>
          <input aria-label="Photo of your working" type="file" accept="image/*" capture="environment" onChange={(e) => choose(e.target.files?.[0])} className="sr-only" />
        </label>
        <div>
          <label className={fieldLabel} htmlFor="check-question">The question (optional)</label>
          <input id="check-question" aria-label="The question (optional)" maxLength={800} value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="e.g. Solve 2x + 3 = 11" className={field} />
        </div>
        <Button type="submit" size="lg" className="w-full" disabled={!file || state === 'checking'}>{state === 'checking' ? 'Checking your working…' : 'Check my working'}</Button>
        <p className={muted}>Lumen checks it line by line and shows the first mistake. The photo is deleted after checking.</p>
      </div>
    </Panel>
  );
  const earlier = items?.filter((c) => c.id !== latest?.id) ?? [];
  return (
    <ToolLayout controls={controls}>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      {latest ? <CheckResult check={latest} /> : (
        <StageEmpty Icon={ScanSearch} title="Your checked working will appear here" body="Each line is marked right or wrong, the first mistake is pointed out, and you get the correct answer with a tip." />
      )}
      {earlier.length > 0 && (
        <section aria-label="Earlier checks">
          <SectionHead title="Earlier checks" count={earlier.length} />
          <div className="space-y-3">{earlier.map((c) => <CheckResult key={c.id} check={c} />)}</div>
        </section>
      )}
      {items !== null && !latest && (
        <Examples title="What a check looks like">
          <ExampleCard><CheckResult check={SAMPLE_CHECK} plain /></ExampleCard>
        </Examples>
      )}
    </ToolLayout>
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
  const timer = (
    <Panel title={phase === 'focus' ? '🎯 Focus' : '☕ Break'} Icon={Timer} className="text-center">
        <p aria-label="Time left" className="my-4 font-mono text-7xl font-semibold tabular-nums tracking-tight text-ink">{mm}:{ss}</p>
        <div className="flex justify-center gap-2">
          {running ? <Button variant="outline" onClick={() => setRunning(false)}>Pause</Button> : <Button onClick={start}>{left < (phase === 'focus' ? focusMin : breakMin) * 60 ? 'Resume' : 'Start'}</Button>}
          <Button variant="ghost" onClick={() => { setRunning(false); setPhase('focus'); setLeft(focusMin * 60); }}>Reset</Button>
        </div>
        <div className="mt-4 flex flex-wrap justify-center gap-2 text-sm">
          <label>Focus <input aria-label="Focus minutes" type="number" min={1} max={180} disabled={running} value={focusMin} onChange={(e) => setFocusMin(Math.max(1, Math.min(180, Number(e.target.value) || 1)))} className="w-16 rounded border border-stone-300 px-1 dark:border-stone-700 dark:bg-stone-950" /> min</label>
          <label>Break <input aria-label="Break minutes" type="number" min={1} max={60} disabled={running} value={breakMin} onChange={(e) => setBreakMin(Math.max(1, Math.min(60, Number(e.target.value) || 1)))} className="w-16 rounded border border-stone-300 px-1 dark:border-stone-700 dark:bg-stone-950" /> min</label>
        </div>
        <input aria-label="What are you working on?" maxLength={80} value={label} onChange={(e) => setLabel(e.target.value)} placeholder="What are you working on?" className={`${field} mt-4`} />
        {error && <p role="alert" className="mt-2 text-sm text-danger">{error}</p>}
    </Panel>
  );
  const sessions = stats?.today.sessions ?? 0;
  return (
    <ToolLayout controls={timer}>
      <section aria-label="Focus stats" className="rounded-2xl border border-line bg-surface-2 p-5 shadow-xs">
        <p className="sr-only">Today: {stats?.today.minutes ?? 0} min in {sessions} session{sessions === 1 ? '' : 's'}. Streak: {stats?.streak ?? 0} day{stats?.streak === 1 ? '' : 's'}</p>
        <dl aria-hidden className="grid grid-cols-3 gap-3">
          {[[`${stats?.today.minutes ?? 0} min`, 'Focused today'], [sessions, sessions === 1 ? 'Session today' : 'Sessions today'], [`🔥 ${stats?.streak ?? 0}`, 'Day streak']].map(([v, k]) => (
            <div key={k} className="rounded-xl border border-line bg-surface-1 p-3">
              <dd className="tabular text-2xl font-semibold text-ink">{v}</dd><dt className="text-xs text-ink-3">{k}</dt>
            </div>
          ))}
        </dl>
        <h2 className="mt-6 text-sm font-semibold text-ink">This week</h2>
        <div className="mt-3 flex h-56 items-end gap-3 border-b border-line pb-px" role="img" aria-label="Minutes per day this week">
          {(stats?.week ?? []).map((d) => (
            <div key={d.day} className="flex h-full flex-1 flex-col items-center justify-end gap-1.5">
              {d.minutes > 0 && <span className="tabular text-2xs text-ink-3">{d.minutes}</span>}
              <div className="w-full max-w-14 rounded-t-md bg-lumen-500/80" style={{ height: `${(d.minutes / max) * 85}%`, minHeight: d.minutes ? 4 : 2, opacity: d.minutes ? 1 : 0.25 }} title={`${d.day}: ${d.minutes} min`} />
            </div>
          ))}
        </div>
        <div aria-hidden className="mt-1.5 flex gap-3">
          {(stats?.week ?? []).map((d) => <span key={d.day} className="flex-1 text-center text-2xs text-ink-3">{new Date(`${d.day}T00:00:00`).toLocaleDateString(dateLocale(), { weekday: 'short' })}</span>)}
        </div>
      </section>
    </ToolLayout>
  );
}
