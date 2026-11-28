'use client';
// 🚀 Grow (phase X): website chat widgets, plans (Razorpay, test mode), school plan (classes and
// usage reports), creator personas. ?tab=widgets|plans|school|creators.
import { Suspense, useEffect } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/lib/auth';
import { useSite } from '@/lib/site';
import { Logo, Splash } from '@/components/ui';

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
    <div className="mx-auto max-w-3xl px-4 py-6">
      <div className="mb-4 flex items-center gap-3">
        <Link href="/"><Logo /></Link>
        <span className="text-stone-400">/</span>
        <h1 className="text-lg font-semibold">🚀 Grow</h1>
        <Link href="/" className="ml-auto text-sm text-lumen-700 hover:underline dark:text-lumen-300">← Back to chats</Link>
      </div>
      {tabs.length === 0 ? <p className="rounded-xl border border-dashed p-6 text-center text-sm text-stone-500">These are switched off on this site.</p> : (
        <>
          <div role="tablist" aria-label="Grow" className="mb-4 flex gap-1 overflow-x-auto border-b border-stone-200 dark:border-stone-800">
            {tabs.map(([t, label]) => (
              <button key={t} role="tab" type="button" aria-selected={tab === t} onClick={() => router.replace(`/grow?tab=${t}`)}
                className={`shrink-0 rounded-t-lg px-3 py-2 text-sm ${tab === t ? 'border-b-2 border-lumen-500 font-medium' : 'text-stone-500'}`}>{label}</button>
            ))}
          </div>
          <div role="tabpanel">
            {tab === 'widgets' && <WidgetsTab />}
            {tab === 'plans' && <PlansTab />}
            {tab === 'school' && <SchoolTab />}
            {tab === 'creators' && <CreatorsTab />}
          </div>
        </>
      )}
    </div>
  );
}

export default function Page() {
  return <Suspense fallback={<Splash />}><GrowPage /></Suspense>;
}
