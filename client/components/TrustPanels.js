'use client';
import { X as XClose } from 'lucide-react';
import { AlertTriangle, Bot, Brain, Check, FileText, HelpCircle, Languages, Link2, MessageSquare, Drama, ShieldCheck, Sparkles, Users } from 'lucide-react';
// Phase E panels under a reply: the fact-check badge and panel (a second model's check, with
// confidence and the phrases it is unsure of marked in the reply), "Why did it say that?", the
// script toggle (Bangla/Devanagari ⇄ Roman) and "Explain to my parents" (WhatsApp-ready).
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { Markdown } from '@/lib/markdown';

const box = 'mt-2 rounded-xl border border-stone-200 bg-stone-50 p-3 text-sm dark:border-stone-800 dark:bg-stone-900/60';
const small = 'rounded-lg px-3 py-1.5 text-sm';
const close = 'ml-auto rounded-md px-2 text-stone-500 hover:bg-stone-200 dark:hover:bg-stone-800';
const primary = `${small} bg-lumen-500 font-medium text-stone-950 hover:bg-lumen-400 disabled:opacity-50`;

export const VERDICTS = {
  agree: { icon: Check, text: 'Checked', cls: 'border-success/30 bg-success/10 text-success' },
  disagree: { icon: AlertTriangle, text: 'Second model disagreed', cls: 'border-warning/30 bg-warning/10 text-warning' },
  unsure: { icon: HelpCircle, text: 'Could not confirm', cls: 'border-line bg-surface-1 text-ink-2' },
};

// The badge on a checked reply. Click to open the details.
export function FactBadge({ check, onOpen }) {
  if (!check) return null;
  const v = VERDICTS[check.verdict];
  const more = check.verdict === 'disagree' && check.issues ? ` on ${check.issues} point${check.issues > 1 ? 's' : ''}` : '';
  return (
    <button type="button" onClick={onOpen} aria-label={`Fact check: ${v.text}${more}`}
      className={`mt-3 inline-flex h-6 items-center gap-1 rounded-full border px-2.5 text-2xs font-medium transition hover:brightness-95 ${v.cls}`}>
      <v.icon aria-hidden className="h-3 w-3" />{v.text}{more}
      <span className="opacity-70">· {check.confidence} confidence{check.flags ? ` · ${check.flags} flagged` : ''}</span>
    </button>
  );
}

// Marks the phrases the checker was unsure of inside the rendered reply (text nodes only).
export function markPhrases(root, flags) {
  if (!root || !flags?.length) return;
  for (const f of flags) {
    if (root.querySelector(`mark[data-flag="${CSS.escape(f.quote)}"]`)) continue;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const at = node.nodeValue.indexOf(f.quote);
      if (at < 0 || node.parentElement?.closest('pre, code, mark')) continue;
      const hit = node.splitText(at);
      hit.splitText(f.quote.length);
      const mark = document.createElement('mark');
      mark.dataset.flag = f.quote;
      mark.title = `Unsure: ${f.reason}`;
      mark.setAttribute('aria-label', `${f.quote} (flagged as unsure: ${f.reason})`);
      mark.className = 'rounded bg-amber-200/70 px-0.5 underline decoration-amber-500 decoration-dotted dark:bg-amber-700/40 dark:text-inherit';
      hit.replaceWith(mark);
      mark.append(hit);
      break;
    }
  }
}

function CheckDetails({ check }) {
  if (!check) return null;
  const v = VERDICTS[check.verdict];
  return (
    <div className={`rounded-lg border p-2 ${v.cls}`} aria-label="Fact check result">
      <p className="flex items-center gap-1.5 font-medium"><v.icon aria-hidden className="h-4 w-4" />{v.text} · {check.confidence} confidence</p>
      {check.summary && <p className="mt-1">{check.summary}</p>}
      {check.issues?.length > 0 && (
        <ul className="mt-1 list-disc pl-5">{check.issues.map((x) => <li key={x.claim}><b>{x.claim}</b>{x.correction && ` → ${x.correction}`}</li>)}</ul>
      )}
      {check.flags?.length > 0 && (
        <div className="mt-1"><p className="text-xs opacity-80">Unsure (marked in the reply):</p>
          <ul className="list-disc pl-5 text-xs">{check.flags.map((x) => <li key={x.quote}>“{x.quote}” — {x.reason}</li>)}</ul></div>
      )}
      <p className="mt-1 text-[11px] opacity-70">Checked by {check.model}{check.sameModel ? ' (other models were busy, so the same model checked itself)' : ''}. A second opinion, not proof.</p>
    </div>
  );
}

// "Why did it say that?", with the fact check inside it.
export function WhyPanel({ chatId, message: m, canCheck, onChecked, onClose, startCheck = false }) {
  const [why, setWhy] = useState(null);
  const [error, setError] = useState('');
  const [checking, setChecking] = useState(false);
  useEffect(() => {
    let live = true;
    api(`/api/chats/${chatId}/messages/${m.id}/why`).then((r) => { if (live) setWhy(r.why); }).catch((err) => { if (live) setError(err.message); });
    return () => { live = false; };
  }, [chatId, m.id]);
  async function check() {
    setChecking(true);
    setError('');
    try {
      const r = await api(`/api/chats/${chatId}/messages/${m.id}/fact-check`, { method: 'POST' });
      setWhy((w) => ({ ...w, factCheck: r.factCheck }));
      onChecked?.(r.factCheck);
    } catch (err) { setError(err.message); }
    setChecking(false);
  }
  useEffect(() => { if (startCheck && why && !why.factCheck && !checking) check(); /* eslint-disable-line react-hooks/exhaustive-deps */ }, [startCheck, why]);
  const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };
  return (
    <div className={box} role="region" aria-label="Why did it say that?">
      <div className="flex items-center gap-2">
        <p className="font-medium">Why did it say that?</p>
        <button type="button" onClick={onClose} aria-label="Close why panel" className={close}><XClose aria-hidden className="h-4 w-4" /></button>
      </div>
      {!why && !error && <p className="animate-pulse text-stone-500">Loading…</p>}
      {why && (
        <ul className="mt-2 space-y-1 text-stone-700 dark:text-stone-300">
          <li><Bot aria-hidden className="mr-1.5 inline h-3.5 w-3.5 -translate-y-px text-ink-3" />Written by <b>{why.model ?? 'unknown model'}</b>{why.fromCache ? ' (an identical earlier answer, reused)' : ''}{why.latencyMs != null && ` in ${(why.latencyMs / 1000).toFixed(1)} s`}</li>
          {why.persona && <li><Drama aria-hidden className="mr-1.5 inline h-3.5 w-3.5 -translate-y-px text-ink-3" />Persona: <b>{why.persona}</b></li>}
          {why.recorded && <li><Brain aria-hidden className="mr-1.5 inline h-3.5 w-3.5 -translate-y-px text-ink-3" />{why.memories.length ? <>Memories used: {why.memories.map((t) => <span key={t} className="mr-1 inline-block rounded bg-stone-200 px-1.5 dark:bg-stone-800">{t}</span>)}</> : why.memoriesHidden ? 'The chat owner\'s memories were used (private to them)' : 'No memories used'}</li>}
          {why.files.length > 0 && <li><FileText aria-hidden className="mr-1.5 inline h-3.5 w-3.5 -translate-y-px text-ink-3" />Files: {why.files.join(', ')}</li>}
          {why.sources.length > 0 && <li><Link2 aria-hidden className="mr-1.5 inline h-3.5 w-3.5 -translate-y-px text-ink-3" />Web: {why.sources.map((s) => host(s.url)).join(', ')}{why.searchProvider ? ` (${why.searchProvider})` : ''}</li>}
          {why.language && <li><Languages aria-hidden className="mr-1.5 inline h-3.5 w-3.5 -translate-y-px text-ink-3" />Language: {why.language}</li>}
          {why.recorded && <li><MessageSquare aria-hidden className="mr-1.5 inline h-3.5 w-3.5 -translate-y-px text-ink-3" />Earlier messages it saw: {why.history}{why.media ? ` · ${why.media} image/video` : ''}</li>}
          {why.notes.map((n) => <li key={n}>• {n}</li>)}
          {why.variant && <li><Sparkles aria-hidden className="mr-1.5 inline h-3.5 w-3.5 -translate-y-px text-ink-3" />Rewritten version ({why.variant})</li>}
          {!why.recorded && <li className="text-stone-500">This reply is older than this panel, so only its model and sources are known.</li>}
        </ul>
      )}
      <div className="mt-3 border-t border-stone-200 pt-2 dark:border-stone-800">
        {why?.factCheck ? <CheckDetails check={why.factCheck} /> : canCheck && why && (
          <button type="button" className={primary} disabled={checking} onClick={check}>{checking ? 'Asking a second model…' : <><ShieldCheck aria-hidden className="mr-1.5 inline h-4 w-4 -translate-y-px" />Check facts with a second model</>}</button>
        )}
      </div>
      {error && <p role="alert" className="mt-2 text-red-600 dark:text-red-400">{error}</p>}
    </div>
  );
}

const SCRIPT_NAMES = { roman: 'Roman (abc)', bengali: 'বাংলা', devanagari: 'देवनागरी' };
const scriptOf = (t) => (/[ঀ-৿]/.test(t) ? 'bengali' : /[ऀ-ॿ]/.test(t) ? 'devanagari' : 'roman');

export function ScriptPanel({ chatId, message: m, onClose }) {
  const from = scriptOf(m.content);
  const options = Object.keys(SCRIPT_NAMES).filter((s) => s !== from);
  const [result, setResult] = useState(null);
  const [state, setState] = useState('');
  async function run(to) {
    setState('loading');
    try {
      setResult(await api(`/api/chats/${chatId}/messages/${m.id}/script`, { method: 'POST', body: { to } }));
      setState('');
    } catch (err) { setState(err.message); }
  }
  return (
    <div className={box} role="region" aria-label="Change script">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">Show in</span>
        {options.map((s) => <button key={s} type="button" disabled={state === 'loading'} onClick={() => run(s)} className={`${small} border border-stone-300 hover:border-lumen-400 dark:border-stone-700`}>{SCRIPT_NAMES[s]}</button>)}
        <button type="button" onClick={onClose} aria-label="Close script panel" className={close}><XClose aria-hidden className="h-4 w-4" /></button>
      </div>
      {state === 'loading' && <p className="mt-2 animate-pulse text-stone-500">Writing it in the other script…</p>}
      {state && state !== 'loading' && <p role="alert" className="mt-2 text-red-600">{state}</p>}
      {result && <div className="mt-3 border-t border-stone-200 pt-3 dark:border-stone-800" aria-label={`Reply in ${SCRIPT_NAMES[result.script]}`}><Markdown text={result.text} /></div>}
    </div>
  );
}

const PARENT_LANGS = [['bn', 'বাংলা'], ['hi', 'हिन्दी'], ['en', 'English']];

export function ParentsPanel({ chatId, message: m, defaultLanguage, onClose }) {
  const [language, setLanguage] = useState(['bn', 'hi', 'en'].includes(defaultLanguage) ? defaultLanguage : 'bn');
  const [result, setResult] = useState(null);
  const [state, setState] = useState('');
  const [copied, setCopied] = useState(false);
  async function run() {
    setState('loading');
    setResult(null);
    try {
      setResult(await api(`/api/chats/${chatId}/messages/${m.id}/parents`, { method: 'POST', body: { language } }));
      setState('');
    } catch (err) { setState(err.message); }
  }
  return (
    <div className={box} role="region" aria-label="Explain to my parents">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium"><Users aria-hidden className="mr-1.5 inline h-3.5 w-3.5 -translate-y-px text-ink-3" />Explain to my parents in</span>
        <select aria-label="Language for parents" value={language} onChange={(e) => setLanguage(e.target.value)} className="rounded-lg border border-stone-300 bg-white px-2 py-1 dark:border-stone-700 dark:bg-stone-950">
          {PARENT_LANGS.map(([c, n]) => <option key={c} value={c}>{n}</option>)}
        </select>
        <button type="button" onClick={run} disabled={state === 'loading'} className={primary}>{state === 'loading' ? 'Writing…' : 'Write it simply'}</button>
        <button type="button" onClick={onClose} aria-label="Close parents panel" className={close}><XClose aria-hidden className="h-4 w-4" /></button>
      </div>
      {state && state !== 'loading' && <p role="alert" className="mt-2 text-red-600">{state}</p>}
      {result && (
        <>
          <p aria-label="Simple explanation" className="mt-3 whitespace-pre-wrap rounded-lg bg-[#dcf8c6] p-3 text-stone-900">{result.text}</p>
          <div className="mt-2 flex gap-2">
            <button type="button" className={`${small} border border-stone-300 dark:border-stone-700`}
              onClick={() => navigator.clipboard.writeText(result.text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }).catch(() => {})}>{copied ? '✓ Copied' : 'Copy'}</button>
            <a href={`https://wa.me/?text=${encodeURIComponent(result.text)}`} target="_blank" rel="noopener noreferrer" className={`${small} bg-[#25d366] font-medium text-white`}>Send on WhatsApp</a>
          </div>
        </>
      )}
    </div>
  );
}
