'use client';
// Studio (phase S): live camera / screen / voice help, a lecture & meeting recorder, two-voice
// podcasts, video summaries and pictures. ?tab=<name>&open=<id> opens an item (notifications).
import { Suspense, useCallback, useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import FeatureShell from '@/components/FeatureShell';
import { useRouter, useSearchParams } from 'next/navigation';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useSite } from '@/lib/site';
import { Splash } from '@/components/ui';

const loading = () => <div aria-hidden className="shimmer-card h-[60vh] rounded-2xl border border-line" />;
const LiveTab = dynamic(() => import('@/components/StudioTabs').then((m) => m.LiveTab), { ssr: false, loading });
const RecorderTab = dynamic(() => import('@/components/StudioTabs').then((m) => m.RecorderTab), { ssr: false, loading });
const PodcastTab = dynamic(() => import('@/components/StudioTabs').then((m) => m.PodcastTab), { ssr: false, loading });
const VideoTab = dynamic(() => import('@/components/StudioTabs').then((m) => m.VideoTab), { ssr: false, loading });
const PicturesTab = dynamic(() => import('@/components/StudioTabs').then((m) => m.PicturesTab), { ssr: false, loading });

// Tab icons come from lib/explore.js (Lucide).
const TABS = [['live', 'Live', 'live_mode'], ['recorder', 'Recorder', 'recorder'], ['podcast', 'Podcast', 'podcasts'], ['video', 'Video', 'video_summary'], ['pictures', 'Pictures', 'image_studio']];

function StudioPage() {
  const { user } = useAuth();
  const { feature } = useSite();
  const router = useRouter();
  const params = useSearchParams();
  const [status, setStatus] = useState(null);
  const refresh = useCallback(() => api('/api/studio/status').then(setStatus).catch(() => {}), []);
  useEffect(() => { if (user) refresh(); }, [user, refresh]);
  const tabs = TABS.filter(([, , f]) => feature(f));
  const tab = tabs.some(([t]) => t === params.get('tab')) ? params.get('tab') : tabs[0]?.[0];
  const open = params.get('open');
  useEffect(() => { if (user === null) router.replace('/login'); }, [user, router]);
  if (!user) return <Splash />;
  return (
    <FeatureShell area="studio" tabs={tabs} tab={tab} onTab={(t) => router.replace(`/studio?tab=${t}`)} tabsLabel="Studio" tool
      off={<p className="empty-state">The studio is switched off on this site.</p>}>
      {tab === 'live' && <LiveTab status={status} refresh={refresh} />}
      {tab === 'recorder' && <RecorderTab status={status} refresh={refresh} open={open} />}
      {tab === 'podcast' && <PodcastTab status={status} refresh={refresh} open={open} />}
      {tab === 'video' && <VideoTab status={status} refresh={refresh} open={open} />}
      {tab === 'pictures' && <PicturesTab status={status} refresh={refresh} />}
    </FeatureShell>
  );
}

export default function Page() {
  return <Suspense fallback={<Splash />}><StudioPage /></Suspense>;
}
