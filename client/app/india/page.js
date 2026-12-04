'use client';
// 🪔 Built for India (phase T): scheme finder, form helper, official letters / RTI, festival and
// exam calendar, farmer mode. ?tab=<name> opens a tab directly.
import { Suspense, useEffect } from 'react';
import FeatureShell from '@/components/FeatureShell';
import dynamic from 'next/dynamic';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/lib/auth';
import { useSite } from '@/lib/site';
import { Splash } from '@/components/ui';

const loading = () => <p className="text-sm text-stone-500">Loading…</p>;
const SchemesTab = dynamic(() => import('@/components/IndiaTabs').then((m) => m.SchemesTab), { ssr: false, loading });
const FormsTab = dynamic(() => import('@/components/IndiaTabs').then((m) => m.FormsTab), { ssr: false, loading });
const LettersTab = dynamic(() => import('@/components/IndiaTabs').then((m) => m.LettersTab), { ssr: false, loading });
const CalendarTab = dynamic(() => import('@/components/IndiaTabs').then((m) => m.CalendarTab), { ssr: false, loading });
const FarmerTab = dynamic(() => import('@/components/IndiaTabs').then((m) => m.FarmerTab), { ssr: false, loading });

const TABS = [['schemes', '🏛 Schemes', 'scheme_finder'], ['forms', '📄 Forms', 'form_helper'], ['letters', '✉️ Letters & RTI', 'letter_writer'], ['calendar', '📅 Calendar', 'india_calendar'], ['farmer', '🌾 Farmer', 'farmer_mode']];

function IndiaPage() {
  const { user } = useAuth();
  const { feature } = useSite();
  const router = useRouter();
  const params = useSearchParams();
  const tabs = TABS.filter(([, , f]) => feature(f));
  const tab = tabs.some(([t]) => t === params.get('tab')) ? params.get('tab') : tabs[0]?.[0];
  useEffect(() => { if (user === null) router.replace('/login'); }, [user, router]);
  if (!user) return <Splash />;
  return (
    <FeatureShell area="india" tool="all" tabs={tabs} tab={tab} onTab={(t) => router.replace(`/india?tab=${t}`)} tabsLabel="For India"
      off={<p className="empty-state">These tools are switched off on this site.</p>}>
      {tab === 'schemes' && <SchemesTab />}
      {tab === 'forms' && <FormsTab />}
      {tab === 'letters' && <LettersTab />}
      {tab === 'calendar' && <CalendarTab />}
      {tab === 'farmer' && <FarmerTab />}
    </FeatureShell>
  );
}

export default function Page() {
  return <Suspense fallback={<Splash />}><IndiaPage /></Suspense>;
}
