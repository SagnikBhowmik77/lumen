'use client';
import { useEffect, useRef } from 'react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth';
import Landing from '@/components/Landing';
import { Splash } from '@/components/ui';

// The chat app loads only for signed-in people, so the landing page stays light.
const ChatApp = dynamic(() => import('@/components/ChatApp'), { ssr: false, loading: () => <Splash /> });

export default function Home() {
  const { user } = useAuth();
  const router = useRouter();
  // Signed-out visitors see the landing page. Someone who signs out here goes to the log-in page.
  const wasSignedIn = useRef(false);
  useEffect(() => {
    if (user) wasSignedIn.current = true;
    else if (user === null && wasSignedIn.current) router.replace('/login');
    // A stale token was refused: show the landing page after all.
    if (user === null) delete document.documentElement.dataset.auth;
    if (user) document.documentElement.dataset.auth = '1';
  }, [user, router]);
  if (user) return <ChatApp />;
  if (user === null && wasSignedIn.current) return <Splash />;
  // Still checking (and the server render): the landing page, or the splash for a signed-in browser.
  return (
    <>
      <div className="landing-root"><Landing /></div>
      <div className="boot-splash"><Splash /></div>
    </>
  );
}
