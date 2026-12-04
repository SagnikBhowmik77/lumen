'use client';
// 🚀 Grow (phase X): website chat widgets, plans (Razorpay, test mode), school plan (classes and
// usage reports), creator personas. ?tab=widgets|plans|school|creators.
import { Suspense, useEffect } from 'react';
import FeatureShell from '@/components/FeatureShell';
import dynamic from 'next/dynamic';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/lib/auth';
import { useSite } from '@/lib/site';
import { Splash } from '@/components/ui';

const loading = () => <p className="text-sm text-stone-500">Loading…</p>;
const WidgetsTab = dynamic(() => import('@/components/BusinessTabs').then((m) => m.WidgetsTab), { ssr: false, loading });
const PlansTab = dynamic(() => import('@/components/BusinessTabs').then((m) => m.PlansTab), { ssr: false, loading });
const SchoolTab = dynamic(() => import('@/components/BusinessTabs').then((m) => m.SchoolTab), { ssr: false, loading });
const CreatorsTab = dynamic(() => import('@/components/BusinessTabs').then((m) => m.CreatorsTab), { ssr: false, loading });

const TABS = [['creators', '✨ Creators', 'creator_personas'], ['widgets', '💬 Website widget', 'widgets'], ['school', '🏫 School', 'school_plan'], ['plans', '⭐ Plans', 'pro_plan']];

function GrowPage() {
  const { user } = useAuth();
  const { feature } = useSite();
  const router = useRouter();
  const params = useSearchParams();
  const tabs = TABS.filter(([, , f]) => feature(f));
  const tab = tabs.some(([t]) => t === params.get('tab')) ? params.get('tab') : tabs[0]?.[0];
  useEffect(() => { if (user === null) router.replace('/login'); }, [user, router]);
  if (!user) return <Splash />;
  return (
    <FeatureShell area="grow" tool="all" tabs={tabs} tab={tab} onTab={(t) => router.replace(`/grow?tab=${t}`)} tabsLabel="Grow"
      off={<p className="empty-state">These are switched off on this site.</p>}>
      {tab === 'widgets' && <WidgetsTab />}
      {tab === 'plans' && <PlansTab />}
      {tab === 'school' && <SchoolTab />}
      {tab === 'creators' && <CreatorsTab />}
    </FeatureShell>
  );
}

export default function Page() {
  return <Suspense fallback={<Splash />}><GrowPage /></Suspense>;
}
