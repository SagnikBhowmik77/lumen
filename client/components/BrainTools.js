'use client';
import { dateLocale } from '@/lib/format';
import { X as XClose } from 'lucide-react';
import { Brain, History } from 'lucide-react';
// Phase Q in the chat screen: "You asked this before" (shown instead of sending when a new chat's
// first question is very close to an earlier one) and "Related chats" under a conversation.
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { api } from '@/lib/api';
import { Markdown } from '@/lib/markdown';
import { Button } from './ui';

const date = (d) => new Date(d).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short', year: 'numeric' });

// Asks the server whether this question was asked before. Never holds up sending for long.
export async function askedBefore(text) {
  try {
    const r = await Promise.race([
      api('/api/brain/similar', { method: 'POST', body: { text: text.slice(0, 4000) } }),
      new Promise((resolve) => { setTimeout(() => resolve({ match: null }), 3000); }),
    ]);
    return r.match;
  } catch { return null; }
}

export function AskedBeforeCard({ match, onOpen, onAskAnyway, onClose }) {
  return (
    <section aria-label="You asked this before" className="mx-auto mb-2 w-full max-w-3xl rounded-xl border border-lumen-300 bg-lumen-50 p-3 text-sm dark:border-lumen-700 dark:bg-lumen-700/15">
      <div className="mb-1 flex items-start gap-2">
        <History aria-hidden className="h-4 w-4 shrink-0 text-lumen-600 dark:text-lumen-400" />
        <div className="min-w-0 flex-1">
          <p className="font-medium">You asked this before</p>
          <p className="text-xs text-stone-600 dark:text-stone-400" data-private>On {date(match.at)}, in “{match.chatTitle}”: “{match.question}”</p>
        </div>
        <button type="button" onClick={onClose} aria-label="Close this" className="rounded px-1.5 text-stone-500 hover:bg-stone-200 dark:hover:bg-stone-800"><XClose aria-hidden className="h-4 w-4" /></button>
      </div>
      <div className="max-h-56 overflow-y-auto rounded-lg bg-white p-2 text-sm dark:bg-stone-900" data-private><Markdown text={match.answer} /></div>
      <div className="mt-2 flex flex-wrap gap-2">
        <Button onClick={onOpen}>Open that chat</Button>
        <Button variant="outline" onClick={onAskAnyway}>Ask again anyway</Button>
        <span className="self-center text-xs text-stone-500">Opening it saves one message from today’s limit.</span>
      </div>
    </section>
  );
}

export function RelatedChats({ chatId, refreshKey, onOpen }) {
  const [chats, setChats] = useState([]);
  useEffect(() => {
    let live = true;
    api(`/api/brain/related/${chatId}`).then((r) => { if (live) setChats(r.chats); }).catch(() => {});
    return () => { live = false; };
  }, [chatId, refreshKey]);
  if (!chats.length) return null;
  return (
    <nav aria-label="Related chats" className="mx-auto mb-1 flex w-full max-w-3xl flex-wrap items-center gap-1.5 px-4 text-xs">
      <span className="text-stone-500">Related:</span>
      {chats.map((c) => (
        <button key={c.id} type="button" onClick={() => onOpen(c.id)} data-private className="max-w-[14rem] truncate rounded-full border border-stone-300 px-2 py-0.5 hover:border-lumen-400 hover:bg-lumen-50 dark:border-stone-700 dark:hover:bg-lumen-700/20" title={c.title}>
          {c.title}
        </button>
      ))}
      <Link href="/brain" className="inline-flex items-center gap-1 text-lumen-700 hover:underline dark:text-lumen-300"><Brain aria-hidden className="h-3.5 w-3.5" />more</Link>
    </nav>
  );
}
