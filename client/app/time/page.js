'use client';
// 🕰 Memory & time: the memory timeline, messages booked for later, letters to your future self,
// the daily digest and the private mood journal. ?tab=<name> opens a tab directly.
import { Suspense, useEffect } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/lib/auth';
import { useSite } from '@/lib/site';
import { Logo, Splash } from '@/components/ui';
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
    <div className="mx-auto max-w-3xl px-4 py-6">
      <div className="mb-4 flex items-center gap-3">
        <Link href="/"><Logo /></Link>
        <span className="text-stone-400">/</span>
        <h1 className="text-lg font-semibold">🕰 Memory &amp; time</h1>
        <Link href="/" className="ml-auto text-sm text-lumen-700 hover:underline dark:text-lumen-300">← Back to chats</Link>
      </div>
      <div role="tablist" aria-label="Memory and time" className="mb-4 flex gap-1 overflow-x-auto border-b border-stone-200 dark:border-stone-800">
        {tabs.map(([t, label]) => (
          <button key={t} role="tab" type="button" aria-selected={tab === t} onClick={() => router.replace(`/time?tab=${t}`)}
            className={`shrink-0 rounded-t-lg px-3 py-2 text-sm ${tab === t ? 'border-b-2 border-lumen-500 font-medium' : 'text-stone-500'}`}>{label}</button>
        ))}
      </div>
      <div role="tabpanel">
        {tab === 'timeline' && <TimelineTab />}
        {tab === 'reminders' && <RemindersTab />}
        {tab === 'letters' && <LettersTab />}
        {tab === 'digest' && <DigestTab />}
        {tab === 'journal' && <JournalTab />}
      </div>
    </div>
  );
}

export default function Page() {
  return <Suspense fallback={<Splash />}><TimePage /></Suspense>;
}
