'use client';
// 🎓 Learn: review what is due, flashcards, quizzes, notes & to-dos, vocabulary, solution checks
// and a Pomodoro timer. ?tab=<name>&open=<id> opens a tab (and one item) directly.
import { Suspense, useCallback, useEffect, useState } from 'react';
import FeatureShell from '@/components/FeatureShell';
import { useRouter, useSearchParams } from 'next/navigation';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { Splash } from '@/components/ui';
import { CheckTab, DecksTab, FocusTab, NotesTab, QuizzesTab, ReviewTab, VocabTab } from '@/components/Learn';

// Tabs laid out as a tool: controls on the left, results on the right (Review keeps the About panel beside it).
const LEARN_TOOLS = ['decks', 'quizzes', 'notes', 'vocab', 'check', 'focus'];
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
    <FeatureShell area="learn" tabs={TABS} tab={tab} onTab={go} tabsLabel="Learn" badges={{ review: due }} tool={LEARN_TOOLS}
      stats={summary ? [[due, 'cards due'], [`${summary.focus.today.minutes} min`, 'focused today'], [`🔥 ${summary.focus.streak}`, 'day streak']] : null}>
      {tab === 'review' && <ReviewTab onReviewed={loadSummary} />}
      {tab === 'decks' && <DecksTab openId={params.get('open')} />}
      {tab === 'quizzes' && <QuizzesTab openId={params.get('open')} />}
      {tab === 'notes' && <NotesTab openId={params.get('open')} />}
      {tab === 'vocab' && <VocabTab initialWord={params.get('word') ?? ''} initialContext={params.get('context') ?? ''} />}
      {tab === 'check' && <CheckTab />}
      {tab === 'focus' && <FocusTab onSaved={loadSummary} />}
    </FeatureShell>
  );
}

export default function Page() {
  return <Suspense fallback={<Splash />}><LearnPage /></Suspense>;
}
