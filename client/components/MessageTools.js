'use client';
import { numLocale } from '@/lib/format';
// Small pieces used by Message: reactions, the rewrite / complexity panel, comparing versions,
// a merged thread summary, pasted attachments, the "More actions" menu, read time and the typing effect.
import { useEffect, useState } from 'react';
import { FileText, MessagesSquare, MoreHorizontal, SmilePlus, X } from 'lucide-react';
import { api } from '@/lib/api';
import { diffWords } from '@/lib/textDiff';
import { Button, Dropdown, IconButton, cn } from './ui';

export const REACTIONS = ['❤️', '😂', '🤯'];
export const VARIANT_LABELS = {
  shorter: 'Shorter', simpler: 'Simpler', formal: 'More formal', bullets: 'Bullet points', longer: 'More detail',
  'level-1': "Like I'm 10", 'level-2': 'Beginner', 'level-3': 'Everyday', 'level-4': 'Advanced', 'level-5': 'Expert',
};
const STYLES = [['shorter', 'Shorter'], ['simpler', 'Simpler'], ['formal', 'More formal'], ['bullets', 'Bullet points'], ['longer', 'More detail']];
const LEVELS = ["Like I'm 10", 'Beginner', 'Everyday', 'Advanced', 'Expert'];
export const PANEL = 'mt-3 animate-fade-up rounded-xl border border-line bg-surface-1 p-3.5 text-sm';

// The header row of an inline panel: a title and a close button.
export function PanelHead({ title, onClose, closeLabel, children }) {
  return (
    <div className="mb-2.5 flex flex-wrap items-center gap-2">
      <span className="font-medium text-ink">{title}</span>
      {children}
      <IconButton label={closeLabel} size="icon-sm" tooltip={false} className="ml-auto h-7 w-7" onClick={onClose}><X className="h-4 w-4" /></IconButton>
    </div>
  );
}

// "412 words · 2 min read" for long replies (about 200 words a minute).
export function readStats(text) {
  const words = (text.match(/\S+/g) ?? []).length;
  return { words, minutes: Math.max(1, Math.round(words / 200)) };
}

// Natural streaming: the text types out smoothly instead of jumping in chunks.
export function useSmoothText(text, enabled) {
  const [shown, setShown] = useState(text);
  useEffect(() => {
    if (!enabled) { setShown(text); return undefined; }
    let frame;
    const tick = () => {
      setShown((s) => {
        if (!text.startsWith(s) || s.length >= text.length) return text;
        const step = Math.max(2, Math.ceil((text.length - s.length) / 12));
        return text.slice(0, s.length + step);
      });
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [text, enabled]);
  return enabled ? shown : text;
}

export function ReactionBar({ m, onReact }) {
  const counts = m.reactions ?? {};
  const mine = new Set(m.myReactions ?? []);
  const shown = REACTIONS.filter((e) => counts[e]);
  return (
    <span className="inline-flex items-center gap-1">
      {shown.map((e) => (
        <button key={e} type="button" onClick={() => onReact(m, e)} aria-pressed={mine.has(e)} aria-label={`${e} ${counts[e]}`}
          className={cn('tabular inline-flex h-7 items-center gap-1 rounded-full border px-2 text-xs transition duration-fast active:scale-95', mine.has(e) ? 'border-lumen-500/40 bg-lumen-500/10 text-ink' : 'border-line text-ink-2 hover:border-line-strong')}>
          {e} {counts[e]}
        </button>
      ))}
      <Dropdown.Root>
        <Dropdown.Trigger asChild>
          <IconButton label="Add a reaction" size="icon-sm" tooltip={false} className="h-7 w-7"><SmilePlus className="h-4 w-4" /></IconButton>
        </Dropdown.Trigger>
        <Dropdown.Content align="start" className="flex min-w-0 gap-0.5 rounded-full p-1">
          {REACTIONS.map((e) => (
            <Dropdown.Item key={e} aria-label={`React ${e}`} onSelect={() => onReact(m, e)} className="rounded-full px-1.5 py-1 text-lg transition-transform data-[highlighted]:scale-110">{e}</Dropdown.Item>
          ))}
        </Dropdown.Content>
      </Dropdown.Root>
    </span>
  );
}

// Rewrite: Shorter / Simpler / ... or a complexity level; each makes a new version of the reply.
export function RewritePanel({ onRewrite, busy, onClose }) {
  const [level, setLevel] = useState(3);
  return (
    <div className={PANEL}>
      <PanelHead title="Rewrite this reply" closeLabel="Close rewrite" onClose={onClose} />
      <div className="flex flex-wrap gap-1.5">
        {STYLES.map(([style, label]) => (
          <Button key={style} size="xs" variant="secondary" disabled={busy} onClick={() => { onRewrite({ style }); onClose(); }} className="rounded-full px-3">{label}</Button>
        ))}
      </div>
      <div className="mt-4">
        <label htmlFor="complexity" className="mb-1 flex justify-between text-xs text-ink-2">
          <span>How complex?</span><strong className="font-medium text-ink">{LEVELS[level - 1]}</strong>
        </label>
        <input id="complexity" type="range" min={1} max={5} step={1} value={level} onChange={(e) => setLevel(Number(e.target.value))} aria-label="Complexity" aria-valuetext={LEVELS[level - 1]} className="w-full accent-lumen-500" />
        <div className="flex justify-between text-2xs text-ink-3"><span>Like I&apos;m 10</span><span>Expert</span></div>
        <Button size="sm" className="mt-2" disabled={busy} onClick={() => { onRewrite({ level }); onClose(); }}>Rewrite at this level</Button>
      </div>
    </div>
  );
}

// Compare two versions of a message word by word: removed words struck through, new ones marked.
export function VersionDiff({ chatId, m, onClose }) {
  const [versions, setVersions] = useState(null);
  const [error, setError] = useState('');
  const [pair, setPair] = useState([0, 0]);
  useEffect(() => {
    api(`/api/chats/${chatId}/messages/${m.id}/versions`).then((r) => {
      setVersions(r.versions);
      const cur = r.versions.findIndex((v) => v.id === m.id);
      setPair([cur > 0 ? cur - 1 : 0, cur >= 0 ? cur : r.versions.length - 1]);
    }).catch((err) => setError(err.message));
  }, [chatId, m.id]);
  const label = (v) => `Version ${v.index + 1}${v.variant ? ` (${VARIANT_LABELS[v.variant] ?? v.variant})` : ''}`;
  const parts = versions ? diffWords(versions[pair[0]]?.content ?? '', versions[pair[1]]?.content ?? '') : [];
  return (
    <div className={PANEL}>
      <PanelHead title="Compare" closeLabel="Close comparison" onClose={onClose}>
        {versions && [0, 1].map((k) => (
          <select key={k} aria-label={k ? 'Newer version' : 'Older version'} value={pair[k]} onChange={(e) => setPair((p) => (k ? [p[0], Number(e.target.value)] : [Number(e.target.value), p[1]]))}
            className="h-7 rounded-md border border-line bg-surface-2 px-2 text-xs text-ink">
            {versions.map((v, i) => <option key={v.id} value={i}>{label(v)}</option>)}
          </select>
        ))}
      </PanelHead>
      {error && <p role="alert" className="text-danger">{error}</p>}
      {versions && (
        <p className="whitespace-pre-wrap leading-relaxed" data-testid="version-diff">
          {parts.map((p, i) => (p.type === 'same' ? <span key={i}>{p.text}</span>
            : p.type === 'add' ? <ins key={i} className="rounded bg-success/15 text-ink no-underline">{p.text}</ins>
              : <del key={i} className="rounded bg-danger/15 text-ink-2">{p.text}</del>))}
        </p>
      )}
      <p className="mt-2 text-2xs text-ink-3"><ins className="bg-success/15 no-underline">added</ins> · <del className="bg-danger/15">removed</del></p>
    </div>
  );
}

export function ThreadSummary({ thread, onOpen }) {
  return (
    <div className="mt-3 rounded-xl border border-line border-l-lumen-500 bg-surface-1 px-3.5 py-2.5 text-sm [border-left-width:3px]">
      <div className="mb-0.5 flex items-center gap-1.5 text-xs font-medium text-lumen-700 dark:text-lumen-300"><MessagesSquare aria-hidden className="h-3.5 w-3.5" />From a side thread</div>
      <p className="text-ink">{thread.summary}</p>
      {thread.chatId && <button type="button" onClick={() => onOpen(thread.chatId)} className="mt-1 text-xs font-medium text-lumen-700 underline-offset-2 hover:underline dark:text-lumen-300">Open the thread</button>}
    </div>
  );
}

export function Attachments({ items, onRemove }) {
  const [open, setOpen] = useState(null);
  if (!items?.length) return null;
  return (
    <div className="flex max-w-[85%] flex-col items-end gap-1">
      <div className="flex flex-wrap justify-end gap-1">
        {items.map((a, i) => (
          <span key={`${a.name}-${i}`} className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-line bg-surface-2 px-2 text-xs text-ink-2">
            <button type="button" onClick={() => setOpen(open === i ? null : i)} aria-expanded={open === i} className="inline-flex items-center gap-1 hover:text-ink">
              <FileText aria-hidden className="h-3.5 w-3.5" />{a.name} · <span className="tabular">{(a.chars ?? a.text.length).toLocaleString(numLocale())}</span> chars
            </button>
            {onRemove && <button type="button" aria-label={`Remove ${a.name}`} onClick={() => onRemove(i)} className="text-ink-3 hover:text-danger"><X className="h-3.5 w-3.5" /></button>}
          </span>
        ))}
      </div>
      {open !== null && items[open] && <pre className="max-h-48 w-full overflow-auto whitespace-pre-wrap rounded-lg border border-line bg-surface-1 p-2 text-xs">{items[open].text}</pre>}
    </div>
  );
}

// "More actions" menu on a message. items: { label, onClick, hidden, disabled, icon, danger, pressed, separator }.
export function MoreMenu({ label = 'More actions', items }) {
  const visible = items.filter((i) => !i.hidden);
  if (!visible.length) return null;
  return (
    <Dropdown.Root modal={false}>
      <Dropdown.Trigger asChild>
        <IconButton label={label} size="icon-sm" tooltip={false} className="h-7 w-7"><MoreHorizontal className="h-4 w-4" /></IconButton>
      </Dropdown.Trigger>
      <Dropdown.Content align="end" collisionPadding={12} className="w-60">
        {visible.map((i, n) => (
          <span key={i.label} className="contents">
            {i.separator && n > 0 && <Dropdown.Separator />}
            <Dropdown.Item icon={i.icon} danger={i.danger} disabled={i.disabled} aria-pressed={i.pressed} onSelect={() => i.onClick()}>{i.label}</Dropdown.Item>
          </span>
        ))}
      </Dropdown.Content>
    </Dropdown.Root>
  );
}
