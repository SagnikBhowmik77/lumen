'use client';
// 🕰 Memory & time: the memory timeline, messages booked for later, letters to your future self,
// the daily digest and the private mood journal. ?tab=<name> opens a tab directly.
import { Suspense, useEffect } from 'react';
import FeatureShell from '@/components/FeatureShell';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/lib/auth';
import { useSite } from '@/lib/site';
import { Splash } from '@/components/ui';
import { DigestTab, JournalTab, LettersTab, RemindersTab, TimelineTab } from '@/components/TimeTools';

const TABS = [
  ['timeline', '🧠 Memory timeline', 'memory_timeline'], ['reminders', '⏰ Reminders', 'future_messages'], ['letters', '💌 Future you', 'letters'],
  ['digest', '☀️ Daily digest', 'daily_digest'], ['journal', '📓 Mood journal', 'mood_journal'],
];

function TimePage() {
  const { user } = useAuth();
  const { feature } = useSite();
  const router = useRouter();
  const params = useSearchParams();
  const tabs = TABS.filter(([, , f]) => feature(f));
  const tab = tabs.some(([t]) => t === params.get('tab')) ? params.get('tab') : tabs[0]?.[0];
  useEffect(() => { if (user === null) router.replace('/login'); }, [user, router]);
  if (!user) return <Splash />;
  return (
    <FeatureShell area="time" tabs={tabs} tab={tab} onTab={(t) => router.replace(`/time?tab=${t}`)} tabsLabel="Memory and time" tool={['reminders', 'letters', 'digest', 'journal']}
      off={<p className="empty-state">These tools are switched off on this site.</p>}>
      {tab === 'timeline' && <TimelineTab />}
      {tab === 'reminders' && <RemindersTab />}
      {tab === 'letters' && <LettersTab />}
      {tab === 'digest' && <DigestTab />}
      {tab === 'journal' && <JournalTab />}
    </FeatureShell>
  );
}

export default function Page() {
  return <Suspense fallback={<Splash />}><TimePage /></Suspense>;
}
