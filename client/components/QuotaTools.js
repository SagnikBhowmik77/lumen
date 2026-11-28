'use client';
import { clockOpts, dateLocale } from '@/lib/format';
import { X as XClose } from 'lucide-react';
import { Clock } from 'lucide-react';
// Phase K: making the free quota go further. Earned messages (and how to earn them, with the
// referral link), the "send it when the limit resets" offer, and the questions waiting in the queue.
import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { getSocket } from '@/lib/socket';
import { Button } from './ui';

const when = (d) => new Date(d).toLocaleString(dateLocale(), clockOpts({ weekday: 'short', hour: 'numeric', minute: '2-digit' }));

export function CreditsPanel() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  useEffect(() => { api('/api/quota/credits').then(setData).catch((err) => setError(err.message)); }, []);
  if (error) return <p role="alert" className="text-sm text-red-600">{error}</p>;
  if (!data) return <p className="text-sm text-stone-500">Loading…</p>;
  const link = `${window.location.origin}/register?ref=${data.referralCode}`;
  const share = `I use Lumen, a free AI chat app. Join with my link and we both get extra messages: ${link}`;
  return (
    <div className="space-y-4 text-sm">
      <p aria-label="Earned messages" className="text-2xl font-semibold">🎁 {data.balance} <span className="text-sm font-normal text-stone-500">earned messages — used after your daily limit, they don&apos;t expire</span></p>
      <section>
        <h3 className="mb-1 font-medium">Ways to earn</h3>
        <ul className="space-y-1">{data.rules.map((r) => <li key={r.reason}>+{r.amount} · {r.label} <span className="text-xs text-stone-500">(up to {r.perDay} a day)</span></li>)}</ul>
      </section>
      <section>
        <h3 className="mb-1 font-medium">Your invite link</h3>
        <div className="flex gap-2">
          <input readOnly aria-label="Referral link" value={link} onFocus={(e) => e.target.select()} className="w-full rounded-lg border border-stone-300 bg-stone-50 px-2 py-1.5 text-xs dark:border-stone-700 dark:bg-stone-950" />
          <Button onClick={() => navigator.clipboard.writeText(link).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }).catch(() => {})}>{copied ? 'Copied' : 'Copy'}</Button>
        </div>
        <a href={`https://wa.me/?text=${encodeURIComponent(share)}`} target="_blank" rel="noopener noreferrer" className="mt-2 inline-block rounded-lg bg-[#25d366] px-3 py-1.5 text-xs font-medium text-white">Share on WhatsApp</a>
      </section>
      {data.history.length > 0 && (
        <section>
          <h3 className="mb-1 font-medium">Earned</h3>
          <ul aria-label="Credit history" className="space-y-0.5 text-xs">{data.history.map((h, i) => <li key={i} className="flex justify-between"><span>{h.title}</span><span className="text-emerald-700 dark:text-emerald-400">+{h.amount} · {new Date(h.at).toLocaleDateString(dateLocale())}</span></li>)}</ul>
        </section>
      )}
    </div>
  );
}

// Shown when a message could not be sent because the limit or the free AI quota ran out.
export function QueueOffer({ chatId, content, code, onDone }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function queue() {
    setBusy(true);
    try {
      const r = await api('/api/quota/queue', { method: 'POST', body: { chatId, content } });
      onDone(`Queued: Lumen will send it ${when(r.queued.runAt)} and notify you when it is answered.`, r.queued);
    } catch (err) { setError(err.message); }
    setBusy(false);
  }
  return (
    <div role="region" aria-label="Send later" className="mx-auto mb-2 w-full max-w-3xl rounded-xl border border-amber-300 bg-amber-50 px-4 py-2 text-sm dark:border-amber-800 dark:bg-amber-950/30">
      <p className="flex items-center gap-1.5 font-medium"><Clock aria-hidden className="h-4 w-4 text-lumen-600 dark:text-lumen-400" />{code === 'ai_quota_exhausted' ? 'The free AI quota is used up for today.' : 'You have used today\'s messages.'}</p>
      <p className="text-xs text-stone-600 dark:text-stone-400">Lumen can send “{content.length > 80 ? `${content.slice(0, 80)}…` : content}” for you as soon as it resets.</p>
      <div className="mt-1 flex flex-wrap items-center gap-2">
        <Button onClick={queue} disabled={busy}>Send it at reset</Button>
        <a href="/?settings=earn" className="text-xs underline">or earn more messages</a>
        <Button variant="ghost" onClick={() => onDone('')}>No thanks</Button>
      </div>
      {error && <p role="alert" className="mt-1 text-red-600">{error}</p>}
    </div>
  );
}

// Questions from this chat waiting for the reset.
export function QueuedChip({ chatId, refreshKey }) {
  const [queue, setQueue] = useState([]);
  const load = useCallback(() => { if (chatId) api(`/api/quota/queue?chatId=${chatId}`).then((r) => setQueue(r.queue.filter((q) => q.status === 'pending'))).catch(() => {}); }, [chatId]);
  useEffect(() => { load(); }, [load, refreshKey]);
  useEffect(() => {
    const s = getSocket();
    const on = (p) => { if (p.chatId === chatId) load(); };
    s.on('reply:done', on);
    return () => s.off('reply:done', on);
  }, [chatId, load]);
  if (!queue.length) return null;
  return (
    <div aria-label="Queued questions" className="mx-auto mb-1 flex w-full max-w-3xl flex-wrap gap-1 px-4 text-xs">
      {queue.map((q) => (
        <span key={q.id} className="flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 dark:border-amber-800 dark:bg-amber-950/30">
          <Clock aria-hidden className="mr-1 inline h-3.5 w-3.5 -translate-y-px" />“{q.content.slice(0, 40)}{q.content.length > 40 ? '…' : ''}” · {when(q.runAt)}
          <button type="button" aria-label={`Cancel queued: ${q.content.slice(0, 40)}`} onClick={() => api(`/api/quota/queue/${q.id}`, { method: 'DELETE' }).then(load).catch(() => {})} className="text-red-600"><XClose aria-hidden className="h-4 w-4" /></button>
        </span>
      ))}
    </div>
  );
}
