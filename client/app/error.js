'use client';
// Any page that crashes shows this instead of a blank screen (the error is reported by errorReport.js).
import Link from 'next/link';
import StateScreen, { primaryAction, secondaryAction } from '@/components/StateScreen';

export default function PageError({ reset }) {
  return (
    <StateScreen code="Something went wrong" title="This page hit a snag." lit={false}
      body="It has been reported. Try again; if it keeps happening, go back to your chats.">
      <button type="button" onClick={() => reset()} className={primaryAction}>Try again</button>
      <Link href="/" className={secondaryAction}>Back to chats</Link>
    </StateScreen>
  );
}
