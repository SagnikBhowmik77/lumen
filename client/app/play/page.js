'use client';
// 🎯 Play (phase V): the daily challenge everyone gets (en / bn / hi), today's fastest solvers and
// this week's leaderboard. Room games live in each group room (🎮 Games under the chat).
import { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useSite } from '@/lib/site';
import { Logo, Splash } from '@/components/ui';

const card = 'rounded-xl border border-line bg-surface-2 p-4';
const LANGS = [['en', 'English'], ['bn', 'বাংলা'], ['hi', 'हिन्दी']];
const secs = (ms) => `${(ms / 1000).toFixed(1)}s`;
const LANG_KEY = 'lumen.playLanguage';

function Daily() {
  const [language, setLanguage] = useState(() => { try { return localStorage.getItem(LANG_KEY) || 'en'; } catch { return 'en'; } });
  const [daily, setDaily] = useState(null);
  const [board, setBoard] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const loadBoard = useCallback(() => api('/api/play/daily/leaderboard').then(setBoard).catch(() => {}), []);
  useEffect(() => {
    setError('');
    api(`/api/play/daily?language=${language}`).then(setDaily).catch((e) => setError(e.message));
    try { localStorage.setItem(LANG_KEY, language); } catch { /* private mode */ }
  }, [language]);
  useEffect(() => { loadBoard(); }, [loadBoard]);
  async function answer(choice) {
    setBusy(true); setError('');
    try { setDaily(await api('/api/play/daily/answer', { method: 'POST', body: { choice, language } })); loadBoard(); } catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  const a = daily?.answered;
  return (
    <div className="space-y-4">
      <section aria-label="Daily challenge" className={`${card} space-y-3`}>
        <div className="flex items-center gap-2">
          <h2 className="font-semibold">🎯 Today's challenge</h2>
          {daily && <span className="text-xs text-stone-500">{daily.date} · {daily.kind}</span>}
          <select aria-label="Challenge language" value={language} onChange={(e) => setLanguage(e.target.value)} className="ml-auto rounded border border-stone-300 bg-transparent px-1 py-0.5 text-sm dark:border-stone-700">
            {LANGS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </div>
        {!daily && !error && <p className="text-sm text-stone-500">Getting today's puzzle…</p>}
        {daily && (
          <>
            <p className="whitespace-pre-wrap text-base font-medium">{daily.question}</p>
            <div role="group" aria-label="Options" className="grid gap-2 sm:grid-cols-2">
              {daily.options.map((o, i) => {
                const state = !a ? '' : i === a.answer ? 'border-green-500 bg-green-50 dark:bg-green-900/20' : i === a.choice ? 'border-red-500 bg-red-50 dark:bg-red-900/20' : 'opacity-60';
                return (
                  <button key={i} type="button" disabled={Boolean(a) || busy} onClick={() => answer(i)}
                    className={`rounded-xl border border-stone-300 px-3 py-2 text-left text-sm hover:border-lumen-400 disabled:cursor-default dark:border-stone-700 ${state}`}>
                    <span className="mr-1 font-semibold">{'ABCD'[i]}.</span>{o}
                  </button>
                );
              })}
            </div>
            {a && (
              <div role="status" aria-label="Your result" className="rounded-lg bg-stone-50 p-3 text-sm dark:bg-stone-950">
                <p className="font-semibold">{a.correct ? `✅ Right, in ${secs(a.ms)}!` : '❌ Not this time.'}</p>
                {a.explanation && <p>{a.explanation}</p>}
                <p className="text-xs text-stone-500">🔥 Streak: {daily.streak} day{daily.streak === 1 ? '' : 's'} · a new puzzle comes at midnight (India time).</p>
              </div>
            )}
            {!a && <p className="text-xs text-stone-500">One try. The clock started when you opened it.</p>}
          </>
        )}
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      </section>

      {board && (
        <div className="grid gap-4 sm:grid-cols-2">
          <section aria-label="Fastest today" className={card}>
            <h2 className="mb-1 font-semibold">⚡ Fastest today</h2>
            <p className="mb-2 text-xs text-stone-500">{board.solvedToday} of {board.answeredToday} got it right</p>
            {board.today.length === 0 ? <p className="text-sm text-stone-500">No one yet. Be first!</p> : (
              <ol className="space-y-0.5 text-sm">{board.today.map((r) => <li key={r.rank} className={`flex justify-between ${r.me ? 'font-semibold' : ''}`}><span>{r.rank}. {r.me ? 'You' : r.name}</span><span className="tabular-nums">{secs(r.ms)}</span></li>)}</ol>
            )}
          </section>
          <section aria-label="This week" className={card}>
            <h2 className="mb-2 font-semibold">🏆 This week</h2>
            {board.week.length === 0 ? <p className="text-sm text-stone-500">No one yet.</p> : (
              <ol className="space-y-0.5 text-sm">{board.week.map((r) => <li key={r.rank} className={`flex justify-between ${r.me ? 'font-semibold' : ''}`}><span>{r.rank}. {r.me ? 'You' : r.name}</span><span className="tabular-nums">{r.solved} solved</span></li>)}</ol>
            )}
          </section>
        </div>
      )}
      <p className="text-xs text-stone-500">🎮 Room games (quiz battles, Antakshari, riddles, word chain, 20 Questions, Dungeon Master, guess who said it) are in every group room: open a room and press 🎮 Games.</p>
    </div>
  );
}

function PlayPage() {
  const { user } = useAuth();
  const { feature } = useSite();
  const router = useRouter();
  useEffect(() => { if (user === null) router.replace('/login'); }, [user, router]);
  if (!user) return <Splash />;
  return (
    <div className="mx-auto max-w-3xl px-4 py-6">
      <div className="mb-4 flex items-center gap-3">
        <Link href="/"><Logo /></Link>
        <span className="text-stone-400">/</span>
        <h1 className="text-lg font-semibold">🎯 Play</h1>
        <Link href="/" className="ml-auto text-sm text-lumen-700 hover:underline dark:text-lumen-300">← Back to chats</Link>
      </div>
      {feature('daily_challenge') ? <Daily /> : <p className="rounded-xl border border-dashed p-6 text-center text-sm text-stone-500">The daily challenge is switched off on this site.</p>}
    </div>
  );
}

export default function Page() {
  return <Suspense fallback={<Splash />}><PlayPage /></Suspense>;
}
