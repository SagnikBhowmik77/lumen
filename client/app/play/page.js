'use client';
// 🎯 Play (phase V): the daily challenge everyone gets (en / bn / hi), today's fastest solvers and
// this week's leaderboard. Room games live in each group room (🎮 Games under the chat).
import { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Castle, Flame, HelpCircle, Link2, MessageCircleQuestion, Music, Quote, Swords, Target, Timer, Trophy, Zap } from 'lucide-react';
import FeatureShell from '@/components/FeatureShell';
import { ToolLayout, Panel, StageEmpty, muted, tile, tileGrid } from '@/components/ToolKit';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useSite } from '@/lib/site';
import { Splash, cn } from '@/components/ui';

const LANGS = [['en', 'English'], ['bn', 'বাংলা'], ['hi', 'हिन्दी']];
const secs = (ms) => `${(ms / 1000).toFixed(1)}s`;
const LANG_KEY = 'lumen.playLanguage';
const ROOM_GAMES = [
  [Swords, 'Quiz battle', 'Timed rounds on any topic'],
  [Music, 'Antakshari', 'Sing back from the last letter'],
  [HelpCircle, 'Riddles', 'Lumen asks, the room guesses'],
  [Link2, 'Word chain', 'Checked against a dictionary'],
  [MessageCircleQuestion, '20 Questions', 'Yes or no, until someone gets it'],
  [Castle, 'Dungeon Master', 'A story moved by everyone'],
  [Quote, 'Guess who said it', 'Lines from your own chat'],
];

function Board({ label, Icon, sub, rows, empty, right }) {
  return (
    <Panel aria-label={label} title={label} Icon={Icon}>
      {sub && <p className={cn(muted, '-mt-2 mb-3')}>{sub}</p>}
      {rows.length === 0 ? <p className="text-sm text-ink-3">{empty}</p> : (
        <ol className="divide-y divide-line text-sm">
          {rows.map((r) => (
            <li key={r.rank} className={cn('flex items-center justify-between gap-3 py-2', r.me && 'font-semibold text-ink')}>
              <span className="flex min-w-0 items-center gap-2.5">
                <span className={cn('grid h-6 w-6 shrink-0 place-items-center rounded-full text-xs tabular-nums', r.rank <= 3 ? 'bg-lumen-500/15 text-lumen-700 dark:text-lumen-300' : 'bg-surface-3 text-ink-3')}>{r.rank}<span className="sr-only">. </span></span>
                <span className="truncate">{r.me ? 'You' : r.name}</span>
              </span>
              <span className="shrink-0 tabular-nums text-ink-2">{right(r)}</span>
            </li>
          ))}
        </ol>
      )}
    </Panel>
  );
}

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

  const controls = (
    <>
      <Panel title="Your day" Icon={Flame}>
        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-xl bg-surface-1 p-3">
            <p className="text-2xl font-semibold tabular-nums text-ink">{daily?.streak ?? 0}</p>
            <p className={muted}>day streak</p>
          </div>
          <div className="rounded-xl bg-surface-1 p-3">
            <p className="text-2xl font-semibold tabular-nums text-ink">{a ? (a.correct ? secs(a.ms) : '—') : '…'}</p>
            <p className={muted}>{a ? (a.correct ? 'your time today' : 'missed today') : 'not answered yet'}</p>
          </div>
        </div>
        <ul className="mt-4 space-y-2 text-sm text-ink-2">
          <li className="flex gap-2"><Target aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-lumen-500" />One puzzle a day, the same for everyone.</li>
          <li className="flex gap-2"><Timer aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-lumen-500" />One try. The clock starts when you open it.</li>
          <li className="flex gap-2"><Flame aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-lumen-500" />Solve it on days in a row to grow your streak.</li>
        </ul>
      </Panel>
    </>
  );

  return (
    <ToolLayout controls={controls}>
      <section aria-label="Daily challenge" className="space-y-4 rounded-2xl border border-line bg-surface-2 p-5 shadow-xs sm:p-6">
        <div className="flex flex-wrap items-center gap-2.5">
          <span aria-hidden className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-lumen-500/10 text-lumen-600 dark:text-lumen-400"><Target className="h-4 w-4" /></span>
          <h2 className="text-[0.95rem] font-semibold tracking-[-0.01em] text-ink">Today's challenge</h2>
          {daily && <span className="rounded-full bg-surface-3 px-2 py-0.5 text-xs text-ink-2">{daily.date} · {daily.kind}</span>}
          <select aria-label="Challenge language" value={language} onChange={(e) => setLanguage(e.target.value)} className="ml-auto rounded-lg border border-line bg-surface-1 px-2 py-1 text-sm text-ink">
            {LANGS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </div>
        {!daily && !error && <StageEmpty Icon={Target} title="Getting today's puzzle…" body="It is the same puzzle for everyone today." className="min-h-[16rem] lg:min-h-[18rem]" />}
        {daily && (
          <>
            <div className="stage rounded-2xl border border-line px-5 py-8 sm:px-8 sm:py-10">
              <p className="whitespace-pre-wrap text-lg font-medium leading-relaxed text-ink sm:text-xl">{daily.question}</p>
            </div>
            <div role="group" aria-label="Options" className="grid gap-3 sm:grid-cols-2">
              {daily.options.map((o, i) => {
                const state = !a ? '' : i === a.answer ? 'border-success bg-success/10' : i === a.choice ? 'border-danger bg-danger/10' : 'opacity-60';
                return (
                  <button key={i} type="button" disabled={Boolean(a) || busy} onClick={() => answer(i)}
                    className={cn('rounded-xl border border-line bg-surface-1 px-4 py-3 text-left text-sm text-ink transition duration-fast hover:-translate-y-0.5 hover:border-lumen-400 hover:shadow-sm disabled:cursor-default disabled:hover:translate-y-0 disabled:hover:shadow-none', state)}>
                    <span className="mr-1 font-semibold text-lumen-600 dark:text-lumen-400">{'ABCD'[i]}.</span>{o}
                  </button>
                );
              })}
            </div>
            {a && (
              <div role="status" aria-label="Your result" className={cn('rounded-xl border p-4 text-sm', a.correct ? 'border-success/40 bg-success/10' : 'border-danger/40 bg-danger/10')}>
                <p className="font-semibold text-ink">{a.correct ? `✅ Right, in ${secs(a.ms)}!` : '❌ Not this time.'}</p>
                {a.explanation && <p className="mt-1 text-ink-2">{a.explanation}</p>}
                <p className={cn(muted, 'mt-2')}>🔥 Streak: {daily.streak} day{daily.streak === 1 ? '' : 's'} · a new puzzle comes at midnight (India time).</p>
              </div>
            )}
            {!a && <p className={muted}>One try. The clock started when you opened it.</p>}
          </>
        )}
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      </section>

      {board && (
        <div className="grid gap-6 md:grid-cols-2">
          <Board label="Fastest today" Icon={Zap} sub={`${board.solvedToday} of ${board.answeredToday} got it right`} rows={board.today} empty="No one yet. Be first!" right={(r) => secs(r.ms)} />
          <Board label="This week" Icon={Trophy} rows={board.week} empty="No one yet." right={(r) => `${r.solved} solved`} />
        </div>
      )}
      <Panel title="Games in your rooms" Icon={Swords} action={<Link href="/" className="text-xs font-medium text-lumen-600 hover:underline dark:text-lumen-400">Go to your chats</Link>}>
        <p className={cn(muted, '-mt-2 mb-4')}>Open a group room and press Games under the chat. Everyone in the room plays together.</p>
        <ul className={tileGrid}>
          {ROOM_GAMES.map(([Icon, name, line]) => (
            <li key={name} className={cn(tile, 'flex items-center gap-3 bg-surface-1 p-3')}>
              <span aria-hidden className='grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-lumen-500/10 text-lumen-600 dark:text-lumen-400'><Icon className='h-4 w-4' /></span>
              <span className='min-w-0'><span className='block text-sm font-medium text-ink'>{name}</span><span className={muted}>{line}</span></span>
            </li>
          ))}
        </ul>
      </Panel>
    </ToolLayout>
  );
}

function PlayPage() {
  const { user } = useAuth();
  const { feature } = useSite();
  const router = useRouter();
  useEffect(() => { if (user === null) router.replace('/login'); }, [user, router]);
  if (!user) return <Splash />;
  return (
    <FeatureShell area="play" tool="all">
      {feature('daily_challenge') ? <Daily /> : <p className="empty-state">The daily challenge is switched off on this site.</p>}
    </FeatureShell>
  );
}

export default function Page() {
  return <Suspense fallback={<Splash />}><PlayPage /></Suspense>;
}
