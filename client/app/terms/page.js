'use client';
// Phase Z2: the terms of service, written and edited by admins (Admin → Settings & content).
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { api } from '@/lib/api';
import { markdownToHtml } from '@/lib/markdown';
import { Logo } from '@/components/ui';

export default function Page() {
  const [page, setPage] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { api('/api/site/pages/terms').then((r) => { setPage(r.page); document.title = `${r.page.title} · Lumen`; }).catch((err) => setError(err.message)); }, []);
  return (
    <main className="min-h-[100dvh] bg-bg px-4 py-8 text-ink sm:px-8">
      <div className="mx-auto max-w-2xl">
        <div className="flex items-center justify-between">
          <Link href="/" aria-label="Home"><Logo className="text-lg" /></Link>
          <Link href="/" className="inline-flex items-center gap-1 text-sm text-ink-3 hover:text-ink"><ArrowLeft aria-hidden className="h-4 w-4" />Home</Link>
        </div>
        {error && <p role="alert" className="mt-10 text-danger">{error}</p>}
        {!page && !error && <div className="mt-10 space-y-3">{[0, 1, 2, 3].map((i) => <div key={i} className="skeleton h-5" />)}</div>}
        {page && (
          <article className="mt-10">
            <h1 className="text-display-sm font-semibold">{page.title}</h1>
            <div className="md mt-6 text-[0.97rem]" dangerouslySetInnerHTML={{ __html: markdownToHtml(page.body) }} />
            <p className="mt-10 border-t border-line pt-4 text-sm text-ink-3">
              <Link href="/privacy" className="underline">Privacy policy</Link> · <Link href="/terms" className="underline">Terms of service</Link>
            </p>
          </article>
        )}
      </div>
    </main>
  );
}
