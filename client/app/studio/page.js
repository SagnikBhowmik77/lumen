'use client';
// 🎛 Studio (phase S): live camera / screen / voice help, a lecture & meeting recorder, two-voice
// podcasts, video summaries and pictures. ?tab=<name>&open=<id> opens an item (notifications).
import { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { useRouter, useSearchParams } from 'next/navigation';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useSite } from '@/lib/site';
import { Logo, Splash } from '@/components/ui';

const loading = () => <p className="text-sm text-stone-500">Loading…</p>;
const LiveTab = dynamic(() => import('@/components/StudioTabs').then((m) => m.LiveTab), { ssr: false, loading });
const RecorderTab = dynamic(() => import('@/components/StudioTabs').then((m) => m.RecorderTab), { ssr: false, loading });
const PodcastTab = dynamic(() => import('@/components/StudioTabs').then((m) => m.PodcastTab), { ssr: false, loading });
const VideoTab = dynamic(() => import('@/components/StudioTabs').then((m) => m.VideoTab), { ssr: false, loading });
const PicturesTab = dynamic(() => import('@/components/StudioTabs').then((m) => m.PicturesTab), { ssr: false, loading });

const TABS = [['live', '🎥 Live', 'live_mode'], ['recorder', '🎙 Recorder', 'recorder'], ['podcast', '🎧 Podcast', 'podcasts'], ['video', '🎬 Video', 'video_summary'], ['pictures', '🖼 Pictures', 'image_studio']];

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
    <div className="mx-auto max-w-3xl px-4 py-6">
      <div className="mb-4 flex items-center gap-3">
        <Link href="/"><Logo /></Link>
        <span className="text-stone-400">/</span>
        <h1 className="text-lg font-semibold">🎛 Studio</h1>
        <Link href="/" className="ml-auto text-sm text-lumen-700 hover:underline dark:text-lumen-300">← Back to chats</Link>
      </div>
      {tabs.length === 0 ? <p className="rounded-xl border border-dashed p-6 text-center text-sm text-stone-500">The studio is switched off on this site.</p> : (
        <>
          <div role="tablist" aria-label="Studio" className="mb-4 flex gap-1 overflow-x-auto border-b border-stone-200 dark:border-stone-800">
            {tabs.map(([t, label]) => (
              <button key={t} role="tab" type="button" aria-selected={tab === t} onClick={() => router.replace(`/studio?tab=${t}`)}
                className={`shrink-0 rounded-t-lg px-3 py-2 text-sm ${tab === t ? 'border-b-2 border-lumen-500 font-medium' : 'text-stone-500'}`}>{label}</button>
            ))}
          </div>
          <div role="tabpanel">
            {tab === 'live' && <LiveTab status={status} refresh={refresh} />}
            {tab === 'recorder' && <RecorderTab status={status} refresh={refresh} open={open} />}
            {tab === 'podcast' && <PodcastTab status={status} refresh={refresh} open={open} />}
            {tab === 'video' && <VideoTab status={status} refresh={refresh} open={open} />}
            {tab === 'pictures' && <PicturesTab status={status} refresh={refresh} />}
          </div>
        </>
      )}
    </div>
  );
}

export default function Page() {
  return <Suspense fallback={<Splash />}><StudioPage /></Suspense>;
}
