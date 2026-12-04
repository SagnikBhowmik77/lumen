'use client';
// 🧭 Life (phase U): money by chat with charts and budgets, habits, trip planner, gift ideas,
// medicine reminders. ?tab=<name> opens a tab directly (reminder notifications use it).
import { Suspense, useEffect } from 'react';
import FeatureShell from '@/components/FeatureShell';
import dynamic from 'next/dynamic';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/lib/auth';
import { useSite } from '@/lib/site';
import { Splash } from '@/components/ui';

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
    <FeatureShell area="life" tool="all" tabs={tabs} tab={tab} onTab={(t) => router.replace(`/life?tab=${t}`)} tabsLabel="Life"
      off={<p className="empty-state">These tools are switched off on this site.</p>}>
      {tab === 'money' && <MoneyTab />}
      {tab === 'habits' && <HabitsTab />}
      {tab === 'trips' && <TripsTab />}
      {tab === 'gifts' && <GiftsTab />}
      {tab === 'medicines' && <MedicinesTab />}
    </FeatureShell>
  );
}

export default function Page() {
  return <Suspense fallback={<Splash />}><LifePage /></Suspense>;
}
