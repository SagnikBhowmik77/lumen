'use client';
// 🌐 Community: the prompt gallery, badges, the feature-idea board and "What's new".
// ?tab=<name> opens a tab directly.
import { Suspense, useEffect } from 'react';
import FeatureShell from '@/components/FeatureShell';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/lib/auth';
import { useSite } from '@/lib/site';
import { Splash } from '@/components/ui';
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
    <FeatureShell area="community" tabs={tabs} tab={tab} onTab={(t) => router.replace(`/community?tab=${t}`)} tabsLabel="Community"
      off={<p className="empty-state">Community features are switched off right now.</p>}>
      {tab === 'gallery' && <GalleryTab />}
      {tab === 'badges' && <BadgesTab />}
      {tab === 'ideas' && <IdeasTab admin={admin} />}
      {tab === 'news' && <WhatsNewTab admin={admin} />}
    </FeatureShell>
  );
}

export default function Page() {
  return <Suspense fallback={<Splash />}><CommunityPage /></Suspense>;
}
