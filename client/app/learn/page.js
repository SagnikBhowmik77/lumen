'use client';
// 🎓 Learn: review what is due, flashcards, quizzes, notes & to-dos, vocabulary, solution checks
// and a Pomodoro timer. ?tab=<name>&open=<id> opens a tab (and one item) directly.
import { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { Logo, Splash } from '@/components/ui';
import { CheckTab, DecksTab, FocusTab, NotesTab, QuizzesTab, ReviewTab, VocabTab } from '@/components/Learn';

const TABS = [['review', '🔁 Review'], ['decks', '🃏 Flashcards'], ['quizzes', '❓ Quizzes'], ['notes', '📝 Notes'], ['vocab', '📒 Vocabulary'], ['check', '📸 Check my working'], ['focus', '🎯 Focus']];

function LearnPage() {
  const { user } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const tab = TABS.some(([t]) => t === params.get('tab')) ? params.get('tab') : 'review';
  const [summary, setSummary] = useState(null);
  const loadSummary = useCallback(() => api('/api/learn/summary').then(setSummary).catch(() => {}), []);
  useEffect(() => { if (user === null) router.replace('/login'); }, [user, router]);
  useEffect(() => { if (user) loadSummary(); }, [user, loadSummary]);
  if (!user) return <Splash />;
  const go = (t) => router.replace(`/learn?tab=${t}`);
  const due = summary ? summary.due.cards + summary.due.words : 0;
  return (
    <div className="mx-auto max-w-4xl px-4 py-6">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Link href="/"><Logo /></Link>
        <span className="text-stone-400">/</span>
        <h1 className="text-lg font-semibold">🎓 Learn</h1>
        {summary && <span className="text-sm text-stone-500">{due} due · {summary.focus.today.minutes} min focused today · 🔥 {summary.focus.streak}</span>}
        <Link href="/" className="ml-auto text-sm text-lumen-700 hover:underline dark:text-lumen-300">← Back to chats</Link>
      </div>
      <div role="tablist" aria-label="Learn" className="mb-4 flex gap-1 overflow-x-auto border-b border-stone-200 dark:border-stone-800">
        {TABS.map(([t, label]) => (
          <button key={t} role="tab" type="button" aria-selected={tab === t} onClick={() => go(t)}
            className={`shrink-0 rounded-t-lg px-3 py-2 text-sm ${tab === t ? 'border-b-2 border-lumen-500 font-medium' : 'text-stone-500'}`}>
            {label}{t === 'review' && due > 0 && <span className="ml-1 rounded-full bg-lumen-500 px-1.5 text-xs text-stone-950">{due}</span>}
          </button>
        ))}
      </div>
      <div role="tabpanel">
        {tab === 'review' && <ReviewTab onReviewed={loadSummary} />}
        {tab === 'decks' && <DecksTab openId={params.get('open')} />}
        {tab === 'quizzes' && <QuizzesTab openId={params.get('open')} />}
        {tab === 'notes' && <NotesTab openId={params.get('open')} />}
        {tab === 'vocab' && <VocabTab initialWord={params.get('word') ?? ''} initialContext={params.get('context') ?? ''} />}
        {tab === 'check' && <CheckTab />}
        {tab === 'focus' && <FocusTab onSaved={loadSummary} />}
      </div>
    </div>
  );
}

export default function Page() {
  return <Suspense fallback={<Splash />}><LearnPage /></Suspense>;
}
