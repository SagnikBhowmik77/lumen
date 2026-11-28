'use client';
import { X as XClose } from 'lucide-react';
// Phase V: games in a group room. Everyone sees the same game live ('room:game'); answers and
// secrets stay on the server until they are revealed.
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { getSocket } from '@/lib/socket';
import { Button } from './ui';

const input = 'w-full rounded-lg border border-stone-300 bg-white px-2 py-1.5 text-sm dark:border-stone-700 dark:bg-stone-950';
const chip = 'rounded-lg border border-stone-300 px-2 py-1 text-xs hover:border-lumen-400 dark:border-stone-700';
const card = 'rounded-lg bg-stone-50 p-2 text-sm dark:bg-stone-950';
const TOPIC_HINT = {
  quiz: 'Topic, e.g. Indian cricket, Bollywood, science', riddles: 'Theme (optional)', twenty: 'Category (optional), e.g. a fruit',
  dungeon: 'Setting (optional), e.g. a haunted tea garden', wordchain: '', antakshari: '', whosaid: '',
};
const ROUNDS = { quiz: 8, riddles: 5, whosaid: 5 };
const LANGS = [['en', 'English'], ['bn', 'বাংলা'], ['hi', 'हिन्दी']];

function Countdown({ deadline, onEnd }) {
  const [left, setLeft] = useState(() => Math.max(0, Math.ceil((deadline - Date.now()) / 1000)));
  const ended = useRef(false);
  useEffect(() => {
    ended.current = false;
    const tickIt = () => {
      const s = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      setLeft(s);
      if (s === 0 && !ended.current) { ended.current = true; setTimeout(onEnd, 800); }
    };
    tickIt();
    const id = setInterval(tickIt, 250);
    return () => clearInterval(id);
  }, [deadline, onEnd]);
  return <span aria-label="Time left" className={`tabular-nums font-semibold ${left <= 5 ? 'text-red-600' : ''}`}>⏱ {left}s</span>;
}

function Scores({ game, me }) {
  if (!game.scores.length) return null;
  return (
    <ol aria-label="Scores" className="space-y-0.5 text-xs">
      {game.scores.map((s, i) => (
        <li key={s.id} className={`flex justify-between ${s.id === me ? 'font-semibold' : ''}`}><span>{['🥇', '🥈', '🥉'][i] ?? `${i + 1}.`} {s.name}</span><span className="tabular-nums">{s.points}</span></li>
      ))}
    </ol>
  );
}

function TextMove({ label, placeholder, onSend, busy, maxLength = 200 }) {
  const [text, setText] = useState('');
  return (
    <form onSubmit={async (e) => { e.preventDefault(); if (!text.trim()) return; if (await onSend(text.trim())) setText(''); }} className="flex gap-1">
      <input aria-label={label} value={text} onChange={(e) => setText(e.target.value)} maxLength={maxLength} placeholder={placeholder} className={input} />
      <Button type="submit" disabled={busy} className="px-2">{busy ? '…' : 'Send'}</Button>
    </form>
  );
}

function Start({ chatId, kinds, onStarted }) {
  const [kind, setKind] = useState('quiz');
  const [topic, setTopic] = useState('');
  const [language, setLanguage] = useState('en');
  const [rounds, setRounds] = useState(8);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { if (ROUNDS[kind]) setRounds(ROUNDS[kind]); }, [kind]);
  async function go(e) {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      const body = { kind, topic, language, ...(ROUNDS[kind] && { rounds: Number(rounds) }) };
      onStarted((await api(`/api/chats/${chatId}/games`, { method: 'POST', body })).game);
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  }
  return (
    <form onSubmit={go} aria-label="Start a game" className="space-y-2">
      <label className="block text-xs">Game
        <select aria-label="Game" value={kind} onChange={(e) => setKind(e.target.value)} className={input}>
          {kinds.map((k) => <option key={k.kind} value={k.kind}>{k.label}</option>)}
        </select>
      </label>
      {TOPIC_HINT[kind] && <input aria-label="Topic" value={topic} onChange={(e) => setTopic(e.target.value)} maxLength={120} placeholder={TOPIC_HINT[kind]} className={input} />}
      <div className="flex gap-2">
        {kind !== 'wordchain' && kind !== 'whosaid' && (
          <select aria-label="Game language" value={language} onChange={(e) => setLanguage(e.target.value)} className={input}>{LANGS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        )}
        {ROUNDS[kind] && <label className="flex items-center gap-1 text-xs">Rounds<input aria-label="Rounds" type="number" min={3} max={15} value={rounds} onChange={(e) => setRounds(e.target.value)} className={`${input} w-16`} /></label>}
      </div>
      {kind === 'antakshari' && <p className="text-xs text-stone-500">English = song lines in Roman letters; हिन्दी = Devanagari; বাংলা = Bengali script.</p>}
      {kind === 'wordchain' && <p className="text-xs text-stone-500">English words, checked in a free dictionary.</p>}
      {kinds.find((k) => k.kind === kind)?.ai && <p className="text-xs text-stone-500">Setting it up uses one of your messages.</p>}
      <Button type="submit" disabled={busy} className="w-full">{busy ? 'Setting up…' : '▶ Start'}</Button>
      {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
    </form>
  );
}

function Board({ chatId, refreshKey }) {
  const [board, setBoard] = useState(null);
  useEffect(() => { api(`/api/chats/${chatId}/games/leaderboard`).then(setBoard).catch(() => {}); }, [chatId, refreshKey]);
  if (!board?.leaders.length) return null;
  return (
    <section aria-label="Room leaderboard" className="space-y-1">
      <h3 className="text-xs font-semibold uppercase text-stone-500">🏆 This room, all games</h3>
      <ol className="text-xs">{board.leaders.map((l, i) => <li key={l.id} className="flex justify-between"><span>{i + 1}. {l.name}</span><span className="tabular-nums">{l.points} · {l.games} game{l.games === 1 ? '' : 's'}</span></li>)}</ol>
      <ul className="text-[11px] text-stone-500">{board.recent.map((r) => <li key={r.id}>{r.label}{r.topic ? ` (${r.topic})` : ''}: {r.winner ? `${r.winner.name} won` : 'no winner'}</li>)}</ul>
    </section>
  );
}

// ---------------------------------------------------------------------------------------------

function GameView({ game, me, chatId, canEnd, onGame, reload }) {
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState(null);
  const [mine, setMine] = useState(null); // my pick this round (quiz / who said it)
  const base = `/api/chats/${chatId}/games/${game.id}`;
  const round = game.current;
  useEffect(() => { setMine(null); }, [round]);
  const send = useCallback(async (path, body, label = 'move') => {
    setBusy(label); setNote(null);
    try {
      const r = await api(`${base}/${path}`, { method: 'POST', body });
      if (r.game) onGame(r.game);
      if (r.result?.note) setNote({ ok: r.result.ok, text: r.result.note });
      return r.result?.ok !== false;
    } catch (err) { setNote({ ok: false, text: err.message }); return false; } finally { setBusy(''); }
  }, [base, onGame]);
  const active = game.status === 'active';
  const answered = game.answered?.includes(me);

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <b className="text-sm">{game.label}</b>{game.topic && <span className="truncate text-xs text-stone-500">{game.topic}</span>}
        {active && game.deadline && <span className="ml-auto text-xs"><Countdown deadline={game.deadline} onEnd={reload} /></span>}
      </div>

      {game.kind === 'quiz' && (
        <>
          {game.last && (
            <div aria-label="Last question" className={card}>
              <p className="text-xs text-stone-500">Q{game.last.index + 1}: {game.last.q}</p>
              <p>✅ <b>{game.last.options[game.last.answer]}</b>{game.last.explain && <span className="text-xs text-stone-500"> — {game.last.explain}</span>}</p>
              <p className="text-xs">{game.last.results.length ? game.last.results.map((r) => `${r.correct ? '✓' : '✗'} ${r.name}${r.points ? ` +${r.points}` : ''}`).join(' · ') : 'Nobody answered'}</p>
            </div>
          )}
          {active && game.question && (
            <div role="group" aria-label={`Question ${game.current + 1} of ${game.total}`} className="space-y-1">
              <p className="text-xs text-stone-500">Question {game.current + 1} of {game.total} · {game.answered.length} answered</p>
              <p className="font-medium">{game.question.q}</p>
              {game.question.options.map((o, i) => (
                <button key={o} type="button" disabled={answered || busy === 'move'} onClick={() => { setMine(i); send('move', { choice: i }); }}
                  className={`block w-full rounded-lg border px-2 py-1.5 text-left text-sm disabled:cursor-default ${mine === i ? 'border-lumen-500 bg-lumen-100 dark:bg-lumen-700/30' : 'border-stone-300 hover:border-lumen-400 dark:border-stone-700'}`}>
                  <span className="mr-1 font-semibold">{'ABCD'[i]}.</span>{o}
                </button>
              ))}
              {answered && <p className="text-xs text-stone-500">Locked in. Waiting for the others or the timer…</p>}
            </div>
          )}
        </>
      )}

      {game.kind === 'riddles' && (
        <>
          {game.last && <p aria-label="Last riddle" className={card}>{game.last.by ? `🎉 ${game.last.by} solved it: ` : 'Skipped: '}<b>{game.last.answer}</b></p>}
          {active && (
            <>
              <p className="text-xs text-stone-500">Riddle {game.current + 1} of {game.total}</p>
              <p aria-label="Riddle" className="font-medium">🧩 {game.riddle}</p>
              {game.hint && <p className="text-xs">💡 {game.hint}</p>}
              <TextMove label="Your answer" placeholder="Your answer" busy={busy === 'move'} onSend={(text) => send('move', { text })} maxLength={80} />
              <div className="flex gap-1">
                {!game.hint && <button type="button" className={chip} onClick={() => send('action', { action: 'hint' }, 'hint')}>💡 Hint (half points)</button>}
                {canEnd && <button type="button" className={chip} onClick={() => send('action', { action: 'skip' }, 'skip')}>⏭ Skip</button>}
              </div>
            </>
          )}
        </>
      )}

      {game.kind === 'wordchain' && (
        <>
          <p aria-label="Chain" className="flex flex-wrap gap-1">{game.words.map((w, i) => <span key={`${w.word}${i}`} title={w.name} className={`rounded px-1.5 py-0.5 text-xs ${w.by === 'lumen' ? 'bg-lumen-100 dark:bg-lumen-700/30' : 'bg-stone-100 dark:bg-stone-800'}`}>{w.word}</span>)}</p>
          {active && (
            <>
              <p className="text-sm">Next word starts with <b className="text-lg uppercase">{game.letter}</b></p>
              <TextMove label="Your word" placeholder={`A word starting with ${game.letter.toUpperCase()}`} busy={busy === 'move'} onSend={(text) => send('move', { text })} maxLength={30} />
              <button type="button" className={chip} disabled={busy === 'lumen'} onClick={() => send('action', { action: 'lumen' }, 'lumen')}>{busy === 'lumen' ? '…' : "🤖 Lumen's turn"}</button>
            </>
          )}
        </>
      )}

      {game.kind === 'antakshari' && (
        <>
          <ol aria-label="Song lines" className="max-h-48 space-y-0.5 overflow-y-auto text-sm">{game.lines.map((l, i) => <li key={i}><span className="text-xs text-stone-500">{l.name}:</span> {l.text}</li>)}</ol>
          {active && (
            <>
              <p className="text-sm">{game.letter ? <>Next line starts with <b className="text-lg">{game.letter}</b></> : 'Start with any song!'}</p>
              <TextMove label="Your song line" placeholder={game.script === 'latin' ? 'e.g. Tujhe dekha to ye jaana sanam' : game.script === 'devanagari' ? 'हिन्दी में गाने की पंक्ति' : 'বাংলায় গানের লাইন'} busy={busy === 'move'} onSend={(text) => send('move', { text })} maxLength={150} />
              <button type="button" className={chip} disabled={busy === 'lumen'} onClick={() => send('action', { action: 'lumen' }, 'lumen')}>{busy === 'lumen' ? '…' : '🤖 Lumen sings'}</button>
              <p className="text-[11px] text-stone-500">Lumen sings from memory, so its words can be a little off. The letter rule is checked for everyone.</p>
            </>
          )}
        </>
      )}

      {game.kind === 'twenty' && (
        <>
          <p className="text-xs text-stone-500">Lumen is thinking of {game.category}. {game.count} / {game.max} questions.</p>
          <ol aria-label="Questions asked" className="max-h-48 space-y-0.5 overflow-y-auto text-sm">{game.asked.map((a, i) => <li key={i}><span className="text-xs text-stone-500">{a.by}:</span> {a.q} → <b>{a.a}</b></li>)}</ol>
          {game.secret && <p className={card}>The secret was <b>{game.secret}</b>{game.solvedBy ? ` — guessed by ${game.solvedBy}!` : '.'}</p>}
          {active && <TextMove label="Your question" placeholder="Is it bigger than a cat?" busy={busy === 'move'} onSend={(text) => send('move', { text })} />}
        </>
      )}

      {game.kind === 'dungeon' && (
        <>
          <p className="font-semibold">🐉 {game.title}</p>
          <div aria-label="Story" className="max-h-64 space-y-2 overflow-y-auto text-sm">
            {game.scenes.map((s, i) => (
              <div key={i}>
                {s.actions?.length > 0 && <p className="text-xs text-stone-500">{s.actions.map((a) => `${a.name}: ${a.text}`).join(' · ')}</p>}
                <p className="whitespace-pre-wrap">{s.text}</p>
              </div>
            ))}
          </div>
          {active && (
            <>
              {game.scenes.at(-1)?.choices?.length > 0 && <p className="flex flex-wrap gap-1">{game.scenes.at(-1).choices.map((c) => <span key={c} className={chip}>{c}</span>)}</p>}
              {game.pending.length > 0 && <ul aria-label="Waiting actions" className="text-xs">{game.pending.map((p) => <li key={p.id}>🗡 {p.name}: {p.text}</li>)}</ul>}
              <TextMove label="What you do" placeholder="What do you do?" busy={busy === 'move'} onSend={(text) => send('move', { text })} />
              <Button variant="outline" className="w-full" disabled={busy === 'continue'} onClick={() => send('action', { action: 'continue' }, 'continue')}>{busy === 'continue' ? 'The Dungeon Master is writing…' : '📜 What happens next?'}</Button>
            </>
          )}
        </>
      )}

      {game.kind === 'whosaid' && (
        <>
          {game.last && <div aria-label="Last message" className={card}><p className="text-xs italic">“{game.last.text}”</p><p>It was <b>{game.last.author}</b>. {game.last.results.filter((r) => r.correct).map((r) => r.name).join(', ') || 'Nobody'} got it.</p></div>}
          {active && game.text && (
            <div role="group" aria-label={`Who said it? ${game.current + 1} of ${game.total}`} className="space-y-1">
              <blockquote className="rounded-lg border-l-4 border-lumen-400 bg-lumen-50 p-2 text-sm dark:bg-lumen-700/10">“{game.text}”</blockquote>
              <div className="flex flex-wrap gap-1">{game.options.map((o) => (
                <button key={o.id} type="button" disabled={answered || busy === 'move'} onClick={() => { setMine(o.id); send('move', { authorId: o.id }); }}
                  className={`${chip} ${mine === o.id ? 'border-lumen-500 bg-lumen-100 dark:bg-lumen-700/30' : ''}`}>{o.name}</button>
              ))}</div>
              <p className="text-xs text-stone-500">{game.answered.length} guessed</p>
            </div>
          )}
        </>
      )}

      {note && <p role="status" className={`text-xs ${note.ok ? 'text-green-700 dark:text-green-400' : 'text-red-600'}`}>{note.text}</p>}
      {!active && <p className="font-semibold">🏁 Game over</p>}
      <Scores game={game} me={me} />
      {game.log.length > 0 && (
        <details className="text-xs"><summary className="cursor-pointer text-stone-500">What happened</summary>
          <ul className="mt-1 max-h-32 space-y-0.5 overflow-y-auto">{game.log.slice(-15).reverse().map((l, i) => <li key={i} className={l.ok === false ? 'text-stone-400' : ''}>{l.name ? <b>{l.name}</b> : null} {l.text}{l.note ? ` — ${l.note}` : ''}</li>)}</ul>
        </details>
      )}
      {active && canEnd && <button type="button" className={`${chip} text-red-600`} onClick={() => send('end', {}, 'end')}>End game</button>}
    </div>
  );
}

export function GamesPanel({ chatId, me, isOwner, onClose }) {
  const [game, setGame] = useState(undefined);
  const [kinds, setKinds] = useState([]);
  const [error, setError] = useState('');
  const [boardKey, setBoardKey] = useState(0);
  const reload = useCallback(() => {
    api(`/api/chats/${chatId}/games`).then((r) => { setGame((g) => (r.game ? r.game : g?.status === 'ended' ? g : null)); setKinds(r.kinds); }).catch((err) => setError(err.message));
  }, [chatId]);
  useEffect(() => {
    reload();
    const s = getSocket();
    const on = (p) => {
      if (p.chatId !== chatId) return;
      setGame((g) => (!g || g.id !== p.game.id || p.game.version >= g.version ? p.game : g));
      if (p.game.status === 'ended') setBoardKey((k) => k + 1);
    };
    s.on('room:game', on);
    s.on('connect', reload);
    return () => { s.off('room:game', on); s.off('connect', reload); };
  }, [chatId, reload]);
  const onGame = useCallback((g) => setGame((old) => (!old || old.id !== g.id || g.version >= old.version ? g : old)), []);
  return (
    <aside aria-label="Room games" className="w-80 shrink-0 space-y-3 overflow-y-auto border-l border-stone-200 p-3 text-sm dark:border-stone-800">
      <div className="flex items-center justify-between"><span className="font-medium">🎮 Games</span>
        <button type="button" aria-label="Close games" onClick={onClose} className="rounded px-1.5 text-stone-500 hover:bg-stone-200 dark:hover:bg-stone-800"><XClose aria-hidden className="h-4 w-4" /></button></div>
      {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
      {game === undefined ? <p className="text-xs text-stone-500">Loading…</p> : game ? (
        <>
          <GameView key={game.id} game={game} me={me} chatId={chatId} canEnd={isOwner || game.host === me} onGame={onGame} reload={reload} />
          {game.status === 'ended' && <Button variant="outline" className="w-full" onClick={() => setGame(null)}>🎲 New game</Button>}
        </>
      ) : <Start chatId={chatId} kinds={kinds} onStarted={(g) => setGame(g)} />}
      {(!game || game.status === 'ended') && <Board chatId={chatId} refreshKey={boardKey} />}
    </aside>
  );
}
