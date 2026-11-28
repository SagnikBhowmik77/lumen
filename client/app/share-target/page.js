'use client';
// Phase P: where the phone's share menu lands. Text and links (from the address or the service
// worker) become the message of a new chat; a shared image is attached to it. Nothing is sent
// until the person presses Send.
import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/lib/auth';
import { SHARE_CACHE, putShared, sharedText } from '@/lib/shareInbox';
import { Splash } from '@/components/ui';

function ShareTarget() {
  const { user } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const [msg, setMsg] = useState('Opening a new chat with what you shared…');
  useEffect(() => {
    if (user === undefined) return;
    const text = sharedText({ title: params.get('title') ?? '', text: params.get('text') ?? '', url: params.get('url') ?? '' });
    (async () => {
      const files = [];
      // A shared image waits in the Cache Storage (put there by the service worker).
      if (params.get('image') && 'caches' in window) {
        try {
          const cache = await caches.open(SHARE_CACHE);
          for (const req of await cache.keys()) {
            const res = await cache.match(req);
            const blob = await res.blob();
            files.push(new File([blob], decodeURIComponent(res.headers.get('x-file-name') || 'shared-image.jpg'), { type: blob.type }));
            await cache.delete(req);
          }
        } catch { /* no image after all */ }
      }
      try { localStorage.setItem('lumen.draft.new', text); } catch { /* private mode */ }
      if (user === null) {
        // Not signed in: the text waits for after signing in (images need an account to upload).
        setMsg('Sign in, and what you shared will be waiting in a new chat.');
        router.replace('/login');
        return;
      }
      putShared({ text, files });
      router.replace('/');
    })();
  }, [user, params, router]);
  return <div className="grid min-h-screen place-items-center p-6 text-center text-sm text-stone-500" role="status">{msg}</div>;
}

export default function Page() {
  return <Suspense fallback={<Splash />}><ShareTarget /></Suspense>;
}
