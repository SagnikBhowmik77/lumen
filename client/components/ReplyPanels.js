'use client';
import { clockOpts, dateLocale } from '@/lib/format';
import { X as XClose } from 'lucide-react';
import { CalendarCheck } from 'lucide-react';
// The small panels that open under a reply: what went wrong (after 👎), a translation, and a
// calendar event made from a plan in the reply.
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';

const box = 'mt-2 rounded-xl border border-stone-200 bg-stone-50 p-3 text-sm dark:border-stone-800 dark:bg-stone-900/60';
const small = 'rounded-lg px-3 py-1.5 text-sm';

export function FeedbackPanel({ chatId, message: m, onSaved, onClose }) {
  const [comment, setComment] = useState(m.myComment ?? '');
  const [state, setState] = useState('');
  async function save(e) {
    e.preventDefault();
    setState('saving');
    try {
      await api(`/api/chats/${chatId}/messages/${m.id}/feedback`, { method: 'PUT', body: { rating: 'down', comment: comment.trim() } });
      onSaved(comment.trim());
      setState('saved');
      setTimeout(onClose, 900);
    } catch (err) { setState(err.message); }
  }
  return (
    <form onSubmit={save} className={box}>
      <label htmlFor={`fb-${m.id}`} className="mb-1.5 block font-medium">What went wrong? <span className="font-normal text-stone-500">(optional)</span></label>
      <textarea id={`fb-${m.id}`} value={comment} onChange={(e) => setComment(e.target.value)} rows={2} maxLength={1000} autoFocus
        placeholder="Wrong facts, too long, not what I asked…"
        className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 outline-none focus:ring-2 focus:ring-lumen-500 dark:border-stone-700 dark:bg-stone-950" />
      <div className="mt-2 flex items-center justify-end gap-2">
        {state === 'saved' ? <span className="text-emerald-600 dark:text-emerald-400">Thanks, sent.</span>
          : state && state !== 'saving' && <span role="alert" className="mr-auto text-red-600">{state}</span>}
        <button type="button" onClick={onClose} className={`${small} text-stone-600 hover:bg-stone-200 dark:text-stone-300 dark:hover:bg-stone-800`}>Skip</button>
        <button type="submit" disabled={state === 'saving'} className={`${small} bg-lumen-500 font-medium text-stone-950 hover:bg-lumen-400 disabled:opacity-50`}>Send feedback</button>
      </div>
    </form>
  );
}

export function TranslatePanel({ chatId, message: m, languages, defaultLanguage, Markdown, onClose }) {
  const choices = languages.filter((l) => l.code !== 'auto');
  const [language, setLanguage] = useState(choices.some((l) => l.code === defaultLanguage) ? defaultLanguage : 'bn');
  const [result, setResult] = useState(null);
  const [state, setState] = useState('');
  async function run(code) {
    setState('loading');
    setResult(null);
    try {
      const r = await api(`/api/chats/${chatId}/messages/${m.id}/translate`, { method: 'POST', body: { language: code } });
      setResult(r.translation);
      setState('');
    } catch (err) { setState(err.message); }
  }
  return (
    <div className={box}>
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor={`tr-${m.id}`} className="font-medium">Translate into</label>
        <select id={`tr-${m.id}`} value={language} onChange={(e) => setLanguage(e.target.value)}
          className="rounded-lg border border-stone-300 bg-white px-2 py-1 dark:border-stone-700 dark:bg-stone-950">
          {choices.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}
        </select>
        <button type="button" disabled={state === 'loading'} onClick={() => run(language)} className={`${small} bg-lumen-500 font-medium text-stone-950 hover:bg-lumen-400 disabled:opacity-50`}>
          {state === 'loading' ? 'Translating…' : 'Translate'}
        </button>
        <button type="button" onClick={onClose} aria-label="Close translation" className="ml-auto rounded-md px-2 text-stone-500 hover:bg-stone-200 dark:hover:bg-stone-800"><XClose aria-hidden className="h-4 w-4" /></button>
      </div>
      {state && state !== 'loading' && <p role="alert" className="mt-2 text-red-600 dark:text-red-400">{state}</p>}
      {result && <div className="mt-3 border-t border-stone-200 pt-3 dark:border-stone-800"><Markdown text={result.text} /></div>}
    </div>
  );
}

const when = (e) => {
  if (e.allDay) {
    const fmt = (d) => new Date(`${d}T00:00:00`).toLocaleDateString(dateLocale(), { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
    return e.end && e.end !== e.start ? `${fmt(e.start)} – ${fmt(e.end)} (all day)` : `${fmt(e.start)} (all day)`;
  }
  const s = new Date(e.start);
  const end = new Date(e.end);
  return `${s.toLocaleString(dateLocale(), clockOpts({ weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }))} – ${end.toLocaleTimeString(dateLocale(), clockOpts({ hour: 'numeric', minute: '2-digit' }))}`;
};

// Phase R: whether Google is connected (asked only when a panel needs it; quiet on errors).
function useGoogle(want) {
  const [google, setGoogle] = useState(null);
  useEffect(() => {
    if (!want) return undefined;
    let live = true;
    api('/api/integrations').then((r) => { if (live) setGoogle(r.google); }).catch(() => { if (live) setGoogle({ configured: false, connected: false }); });
    return () => { live = false; };
  }, [want]);
  return google;
}

// Phase R: save a reply as a Gmail draft (never sent from Lumen).
export function GmailPanel({ chatId, message: m, onClose }) {
  const google = useGoogle(true);
  const [to, setTo] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState('');
  const [error, setError] = useState('');
  async function save(e) {
    e.preventDefault();
    setBusy(true); setError('');
    try { const r = await api('/api/integrations/google/gmail-draft', { method: 'POST', body: { chatId, messageId: m.id, to } }); setDone(r.link); } catch (err) { setError(err.message); } finally { setBusy(false); }
  }
  return (
    <div className={box}>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          {!google && <p className="animate-pulse text-stone-500">Checking your Google connection…</p>}
          {google && !google.connected && (
            <p className="text-stone-600 dark:text-stone-400">{google.configured
              ? <>Connect Google first: <a href="/automations?tab=connections" className="underline">Automations → Connections</a>.</>
              : 'Gmail drafts are not set up on this server yet.'}</p>
          )}
          {google?.connected && (done
            ? <p>✓ Saved in your Gmail drafts (not sent). <a href={done} target="_blank" rel="noopener noreferrer" className="underline">Open drafts</a></p>
            : (
              <form onSubmit={save} className="flex flex-wrap items-center gap-2">
                <input type="email" aria-label="Email to (optional)" value={to} onChange={(e) => setTo(e.target.value)} maxLength={254} placeholder="To (optional)"
                  className="min-w-0 flex-1 rounded-lg border border-stone-300 bg-white px-2 py-1.5 dark:border-stone-700 dark:bg-stone-950" />
                <button type="submit" disabled={busy} className={`${small} bg-lumen-500 font-medium text-stone-950 hover:bg-lumen-400 disabled:opacity-50`}>{busy ? 'Saving…' : 'Save as Gmail draft'}</button>
              </form>
            ))}
          {error && <p role="alert" className="mt-1 text-red-600 dark:text-red-400">{error}</p>}
        </div>
        <button type="button" onClick={onClose} aria-label="Close Gmail draft" className="rounded-md px-2 text-stone-500 hover:bg-stone-200 dark:hover:bg-stone-800"><XClose aria-hidden className="h-4 w-4" /></button>
      </div>
    </div>
  );
}

export function CalendarPanel({ chatId, message: m, onClose }) {
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    api(`/api/chats/${chatId}/messages/${m.id}/calendar`, { method: 'POST' })
      .then((r) => { if (live) setResult(r); })
      .catch((err) => { if (live) setError(err.message); });
    return () => { live = false; };
  }, [chatId, m.id]);
  // Phase R: with Google connected, the event can go straight into their calendar.
  const google = useGoogle(Boolean(result?.event));
  const [adding, setAdding] = useState(false);
  const [added, setAdded] = useState('');
  async function addDirect() {
    setAdding(true);
    try { const r = await api('/api/integrations/google/calendar', { method: 'POST', body: { chatId, messageId: m.id } }); setAdded(r.link || 'https://calendar.google.com'); } catch (err) { setError(err.message); } finally { setAdding(false); }
  }

  function download() {
    const url = URL.createObjectURL(new Blob([result.ics], { type: 'text/calendar' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: `${result.event.title.replace(/[^\w\- ]+/g, '').trim() || 'event'}.ics` });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <div className={box}>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          {!result && !error && <p className="animate-pulse text-stone-500">Looking for a date in this reply…</p>}
          {error && <p role="alert" className="text-red-600 dark:text-red-400">{error}</p>}
          {result && !result.event && <p className="text-stone-600 dark:text-stone-400">No clear plan with a date in this reply.</p>}
          {result?.event && (
            <>
              <p className="flex items-center gap-1.5 font-medium"><CalendarCheck aria-hidden className="h-4 w-4 text-lumen-600 dark:text-lumen-400" />{result.event.title}</p>
              <p className="text-stone-600 dark:text-stone-400">{when(result.event)}{result.event.location && ` · ${result.event.location}`}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <a href={result.googleUrl} target="_blank" rel="noopener noreferrer" className={`${small} bg-lumen-500 font-medium text-stone-950 hover:bg-lumen-400`}>Add to Google Calendar</a>
                <button type="button" onClick={download} className={`${small} border border-stone-300 hover:bg-stone-100 dark:border-stone-700 dark:hover:bg-stone-800`}>Download .ics</button>
                {google?.connected && (added
                  ? <a href={added} target="_blank" rel="noopener noreferrer" className={`${small} text-green-700 underline dark:text-green-400`}>✓ Added to your calendar</a>
                  : <button type="button" onClick={addDirect} disabled={adding} className={`${small} border border-stone-300 hover:bg-stone-100 disabled:opacity-50 dark:border-stone-700 dark:hover:bg-stone-800`}>{adding ? 'Adding…' : 'Add it for me (connected Google)'}</button>)}
              </div>
            </>
          )}
        </div>
        <button type="button" onClick={onClose} aria-label="Close calendar" className="rounded-md px-2 text-stone-500 hover:bg-stone-200 dark:hover:bg-stone-800"><XClose aria-hidden className="h-4 w-4" /></button>
      </div>
    </div>
  );
}
