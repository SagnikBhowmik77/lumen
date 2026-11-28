'use client';
// 🌐 Community: the prompt gallery, badges, the feature-idea board and "What's new".
// ?tab=<name> opens a tab directly.
import { Suspense, useEffect } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/lib/auth';
import { useSite } from '@/lib/site';
import { Logo, Splash } from '@/components/ui';
import { BadgesTab, GalleryTab, IdeasTab, WhatsNewTab } from '@/components/Community';

const TABS = [
  ['gallery', '💡 Prompt gallery', 'prompt_gallery'], ['badges', '🏅 Badges', 'badges'],
  ['ideas', '🗳 Feature ideas', 'feature_board'], ['news', '✨ What’s new', 'whats_new'],
];

function CommunityPage() {
  const { user } = useAuth();
  const { feature } = useSite();
  const router = useRouter();
  const params = useSearchParams();
  const tabs = TABS.filter(([, , f]) => feature(f));
  const tab = tabs.some(([t]) => t === params.get('tab')) ? params.get('tab') : tabs[0]?.[0];
  useEffect(() => { if (user === null) router.replace('/login'); }, [user, router]);
  if (!user) return <Splash />;
  const admin = user.role === 'admin';
  return (
    <div className="mx-auto max-w-3xl px-4 py-6">
      <div className="mb-4 flex items-center gap-3">
        <Link href="/"><Logo /></Link>
        <span className="text-stone-400">/</span>
        <h1 className="text-lg font-semibold">🌐 Community</h1>
        <Link href="/" className="ml-auto text-sm text-lumen-700 hover:underline dark:text-lumen-300">← Back to chats</Link>
      </div>
      <div role="tablist" aria-label="Community" className="mb-4 flex gap-1 overflow-x-auto border-b border-stone-200 dark:border-stone-800">
        {tabs.map(([t, label]) => (
          <button key={t} role="tab" type="button" aria-selected={tab === t} onClick={() => router.replace(`/community?tab=${t}`)}
            className={`shrink-0 rounded-t-lg px-3 py-2 text-sm ${tab === t ? 'border-b-2 border-lumen-500 font-medium' : 'text-stone-500'}`}>{label}</button>
        ))}
      </div>
      <div role="tabpanel">
        {tab === 'gallery' && <GalleryTab />}
        {tab === 'badges' && <BadgesTab />}
        {tab === 'ideas' && <IdeasTab admin={admin} />}
        {tab === 'news' && <WhatsNewTab admin={admin} />}
        {!tab && <p className="text-sm text-stone-500">Community features are switched off right now.</p>}
      </div>
    </div>
  );
}

export default function Page() {
  return <Suspense fallback={<Splash />}><CommunityPage /></Suspense>;
}
