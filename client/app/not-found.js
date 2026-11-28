import Link from 'next/link';
import StateScreen, { primaryAction, secondaryAction } from '@/components/StateScreen';

export const metadata = { title: 'Page not found · Lumen' };

export default function NotFound() {
  return (
    <StateScreen code="404" title="This page wandered off." lit={false}
      body="The link may be old, or the page was moved. Your chats are safe.">
      <Link href="/" className={primaryAction}>Go to Lumen</Link>
      <Link href="/status" className={secondaryAction}>Check the status page</Link>
    </StateScreen>
  );
}
