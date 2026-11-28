'use client';
// Phase P: the command palette (Ctrl+K). Every action in one searchable list: new chats, pages,
// each Settings tab, theme, select chats, split view, trash, sign out, and jump to any chat by its
// title. ↑ ↓ to move, Enter to run, Esc to close.
import { useEffect, useMemo, useRef, useState } from 'react';
import { t } from '@/lib/i18n';
import { MessageSquare, Search, Users } from 'lucide-react';

const norm = (s) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');

export default function CommandPalette({ actions, chats, onClose, lang }) {
  const [q, setQ] = useState('');
  const [at, setAt] = useState(0);
  const input = useRef(null);
  useEffect(() => { input.current?.focus(); }, []);
  const items = useMemo(() => {
    const words = norm(q).split(/\s+/).filter(Boolean);
    const match = (label) => words.every((w) => norm(label).includes(w));
    const acts = actions.filter((a) => !a.hidden && match(`${a.label} ${a.keywords ?? ''}`));
    const chatItems = (q ? chats.filter((c) => match(c.title)) : chats.slice(0, 5)).slice(0, 8)
      .map((c) => ({ id: `chat-${c.id}`, label: c.title, group: t(lang, 'palette.chats'), icon: c.room?.enabled ? Users : MessageSquare, run: c.open, private: true }));
    const search = q.trim().length >= 2 ? [{ id: 'search', label: `${t(lang, 'palette.searchMessages')}: “${q.trim()}”`, group: t(lang, 'palette.search'), icon: Search, run: () => actions.find((a) => a.id === 'search')?.run(q.trim()) }] : [];
    return [...acts, ...chatItems, ...search];
  }, [q, actions, chats, lang]);
  useEffect(() => { setAt(0); }, [q]);
  const run = (item) => { if (!item) return; onClose(); item.run(); };
  const onKey = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setAt((i) => Math.min(items.length - 1, i + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setAt((i) => Math.max(0, i - 1)); }
    else if (e.key === 'Enter') { e.preventDefault(); run(items[at]); }
    else if (e.key === 'Escape') { e.preventDefault(); onClose(); }
  };
  useEffect(() => { document.getElementById(`cmd-${at}`)?.scrollIntoView({ block: 'nearest' }); }, [at]);
  let lastGroup = null;
  return (
    <div className="fixed inset-0 z-50 flex animate-fade-in items-start justify-center bg-stone-950/40 p-3 pt-[12vh] backdrop-blur-[2px]" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Command palette" onClick={(e) => e.stopPropagation()} className="w-full max-w-lg animate-fade-up overflow-hidden rounded-2xl border border-line bg-surface-3 shadow-lg">
        <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onKey} role="combobox" aria-expanded="true" aria-controls="cmd-list" aria-activedescendant={items[at] ? `cmd-${at}` : undefined}
          placeholder={t(lang, 'palette.placeholder')} aria-label="Command" className="h-12 w-full border-b border-line bg-transparent px-4 text-base text-ink outline-none placeholder:text-ink-3" />
        <ul id="cmd-list" role="listbox" aria-label="Commands" className="max-h-[55vh] overflow-y-auto p-1.5 text-sm">
          {items.length === 0 && <li className="px-4 py-8 text-center text-ink-3">{t(lang, 'palette.nothing')}</li>}
          {items.map((item, i) => {
            const header = item.group !== lastGroup ? item.group : null;
            lastGroup = item.group;
            return [
              header && <li key={`h-${item.group}`} role="presentation" className="px-2.5 pb-1 pt-2.5 text-2xs font-semibold uppercase tracking-wider text-ink-3">{header}</li>,
              <li key={item.id} id={`cmd-${i}`} role="option" aria-selected={i === at} data-private={item.private ? '' : undefined}
                onMouseMove={() => setAt(i)} onClick={() => run(item)}
                className={`flex h-9 cursor-pointer items-center gap-3 rounded-lg px-2.5 text-ink ${i === at ? 'bg-ink/[0.06]' : ''}`}>
                <span className="grid w-5 place-items-center text-ink-3" aria-hidden>{typeof item.icon === 'string' ? item.icon : item.icon ? <item.icon className="h-4 w-4" /> : null}</span>
                <span className="min-w-0 flex-1 truncate">{item.label}</span>
                {item.keys && <kbd className="rounded border border-line bg-surface-1 px-1.5 font-mono text-[10px] text-ink-3">{item.keys}</kbd>}
              </li>,
            ];
          })}
        </ul>
      </div>
    </div>
  );
}
