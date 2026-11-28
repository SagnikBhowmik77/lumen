'use client';
// 🧭 Life (phase U): money by chat with charts and budgets, habits, trip planner, gift ideas,
// medicine reminders. ?tab=<name> opens a tab directly (reminder notifications use it).
import { Suspense, useEffect } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/lib/auth';
import { useSite } from '@/lib/site';
import { Logo, Splash } from '@/components/ui';

const loading = () => <p className="text-sm text-stone-500">Loading…</p>;
const MoneyTab = dynamic(() => import('@/components/LifeTabs').then((m) => m.MoneyTab), { ssr: false, loading });
const HabitsTab = dynamic(() => import('@/components/LifeTabs').then((m) => m.HabitsTab), { ssr: false, loading });
const TripsTab = dynamic(() => import('@/components/LifeTabs').then((m) => m.TripsTab), { ssr: false, loading });
const GiftsTab = dynamic(() => import('@/components/LifeTabs').then((m) => m.GiftsTab), { ssr: false, loading });
const MedicinesTab = dynamic(() => import('@/components/LifeTabs').then((m) => m.MedicinesTab), { ssr: false, loading });

const TABS = [['money', '💰 Money', 'expenses'], ['habits', '✅ Habits', 'habits'], ['trips', '🧳 Trips', 'trips'], ['gifts', '🎁 Gifts', 'gifts'], ['medicines', '💊 Medicines', 'medicines']];

function LifePage() {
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
        <h1 className="text-lg font-semibold">🧭 Life</h1>
        <Link href="/" className="ml-auto text-sm text-lumen-700 hover:underline dark:text-lumen-300">← Back to chats</Link>
      </div>
      {tabs.length === 0 ? <p className="rounded-xl border border-dashed p-6 text-center text-sm text-stone-500">These tools are switched off on this site.</p> : (
        <>
          <div role="tablist" aria-label="Life" className="mb-4 flex gap-1 overflow-x-auto border-b border-stone-200 dark:border-stone-800">
            {tabs.map(([t, label]) => (
              <button key={t} role="tab" type="button" aria-selected={tab === t} onClick={() => router.replace(`/life?tab=${t}`)}
                className={`shrink-0 rounded-t-lg px-3 py-2 text-sm ${tab === t ? 'border-b-2 border-lumen-500 font-medium' : 'text-stone-500'}`}>{label}</button>
            ))}
          </div>
          <div role="tabpanel">
            {tab === 'money' && <MoneyTab />}
            {tab === 'habits' && <HabitsTab />}
            {tab === 'trips' && <TripsTab />}
            {tab === 'gifts' && <GiftsTab />}
            {tab === 'medicines' && <MedicinesTab />}
          </div>
        </>
      )}
    </div>
  );
}

export default function Page() {
  return <Suspense fallback={<Splash />}><LifePage /></Suspense>;
}
