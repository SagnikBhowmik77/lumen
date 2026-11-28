'use client';
import { clockOpts, dateLocale } from '@/lib/format';
import { specialMode } from '@/lib/special';
import { useEffect, useState } from 'react';
import {
  Archive, BarChart3, Bookmark, Brain, CheckSquare, Compass, Gamepad2, Ghost, GraduationCap, History, LayoutGrid, Lamp, LogOut,
  MessagesSquare, Moon, Pin, Rocket, Search, Settings, SquarePen, Star, Trash2, Users, Workflow, Clapperboard, PanelLeftClose,
} from 'lucide-react';
import { api } from '@/lib/api';
import { Avatar, Badge, Button, Dropdown, IconButton, Logo, cn } from './ui';
import { CATEGORY_LABELS, TAG_COLORS, categoryLabel } from '@/lib/categories';
import NotificationBell from './NotificationBell';
import { useT } from '@/lib/i18n';

// Search across every chat: titles, and message text with the matching snippet.
function SearchResults({ q, onSelect }) {
  const [result, setResult] = useState(null);
  useEffect(() => {
    if (q.trim().length < 2) { setResult(null); return undefined; }
    const timer = setTimeout(() => {
      api(`/api/chats/search?q=${encodeURIComponent(q.trim())}`).then(setResult).catch(() => setResult({ chats: [], messages: [] }));
    }, 250);
    return () => clearTimeout(timer);
  }, [q]);
  if (!result) return <p className="px-3 py-4 text-sm text-ink-3">{q.trim().length < 2 ? 'Type at least 2 letters.' : 'Searching…'}</p>;
  if (!result.chats.length && !result.messages.length) {
    return (
      <div className="px-3 py-8 text-center">
        <Search aria-hidden className="mx-auto mb-2 h-5 w-5 text-ink-3" />
        <p className="text-sm font-medium text-ink">Nothing found.</p>
        <p className="mt-0.5 text-xs text-ink-3">Try a shorter word, or search in another language.</p>
      </div>
    );
  }
  return (
    <ul className="space-y-0.5" data-private>
      {result.chats.map((c) => (
        <li key={`c${c.id}`}><button type="button" onClick={() => onSelect(c.id)} className="w-full rounded-lg px-3 py-2 text-left text-sm font-medium text-ink hover:bg-ink/[0.05]">{c.title}</button></li>
      ))}
      {result.messages.map((h) => (
        <li key={`m${h.message.id}`}>
          <button type="button" onClick={() => onSelect(h.chat.id)} className="w-full rounded-lg px-3 py-2 text-left hover:bg-ink/[0.05]">
            <span className="block truncate text-xs font-medium text-ink-3">{h.chat.title}</span>
            <span className="line-clamp-2 text-sm text-ink-2">{h.message.snippet}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function ChatItem({ chat: c, active, onSelect, onAction, selecting, checked, onCheck, tagColors = {} }) {
  const dots = (c.tags ?? []).filter((t) => tagColors[t]).slice(0, 3);
  const category = c.category && c.category !== 'general' ? (CATEGORY_LABELS[c.category]?.[1] ?? c.category) : null;
  const actions = c.isOwner
    ? [['rename', 'Rename'], ['pin', c.pinned ? 'Unpin' : 'Pin'], ['tags', 'Tags…'], ['split', 'Open side by side'], ['archive', c.archived ? 'Unarchive' : 'Archive'], ['delete', 'Delete']]
    : [['split', 'Open side by side'], ['leave', 'Leave room']];
  return (
    <li className="group/item relative">
      {selecting && <input type="checkbox" checked={checked} onChange={() => onCheck(c.id)} aria-label={`Select ${c.title}`} className="absolute left-2 top-2.5 z-10 accent-lumen-500" />}
      <button type="button" onClick={() => (selecting ? onCheck(c.id) : onSelect(c.id))} aria-current={active ? 'page' : undefined}
        className={cn('relative flex h-9 w-full items-center gap-2 rounded-lg pr-8 text-left text-sm transition-colors duration-fast', selecting ? 'pl-8' : 'pl-3',
          active ? 'bg-surface-2 font-medium text-ink shadow-xs ring-1 ring-line dark:bg-surface-3' : 'text-ink-2 hover:bg-ink/[0.05] hover:text-ink')}>
        {active && <span aria-hidden className="absolute -left-2 top-2 h-5 w-[3px] rounded-r-full bg-lumen-500" />}
        {c.room?.enabled && c.room.memberCount > 0 && <Users aria-label="Group room" className="h-3.5 w-3.5 shrink-0 text-ink-3" />}
        <span className="min-w-0 flex-1 truncate" title={[c.title, category, c.tags?.length ? `#${c.tags.join(' #')}` : ''].filter(Boolean).join(' · ')}>{c.title}</span>
        {category && <span aria-label={category} className="shrink-0 text-2xs text-ink-3 md:group-hover/item:opacity-0">{category.replace(/^\p{Extended_Pictographic}\s*/u, '')}</span>}
        {dots.map((t) => <span key={t} aria-label={`#${t}`} title={`#${t}`} className={`h-2 w-2 shrink-0 rounded-full ${TAG_COLORS[tagColors[t]]}`} />)}
      </button>
      {!selecting && (
        <Dropdown.Root modal={false}>
          <Dropdown.Trigger asChild>
            <button type="button" aria-label={`Options for ${c.title}`}
              className="absolute right-1 top-1 grid h-7 w-7 place-items-center rounded-md text-ink-3 transition hover:bg-ink/[0.07] hover:text-ink data-[state=open]:opacity-100 md:opacity-0 md:focus-visible:opacity-100 md:group-hover/item:opacity-100">
              <span aria-hidden className="text-base leading-none">⋯</span>
            </button>
          </Dropdown.Trigger>
          <Dropdown.Content align="start" className="w-44">
            {actions.map(([action, label]) => (
              <Dropdown.Item key={action} danger={action === 'delete' || action === 'leave'} onSelect={() => onAction(action, c)}>{label}</Dropdown.Item>
            ))}
          </Dropdown.Content>
        </Dropdown.Root>
      )}
    </li>
  );
}

// Phase P: actions on the selected chats (only the ones I own can be selected).
function BulkBar({ chats, selected, onCheck, onBulk, onCancel, categories, archived, t }) {
  const mine = chats.filter((c) => c.isOwner);
  const n = selected.size;
  const allOn = n > 0 && mine.every((c) => selected.has(c.id));
  const chip = 'h-7 rounded-md border border-line bg-surface-2 px-2 text-ink-2 transition hover:border-line-strong hover:text-ink disabled:opacity-40';
  return (
    <div role="toolbar" aria-label="Selected chats" className="mb-2 space-y-2 rounded-xl border border-lumen-500/30 bg-surface-2 p-2.5 text-xs shadow-sm">
      <div className="flex items-center gap-2">
        <label className="flex items-center gap-1.5 text-ink-2"><input type="checkbox" className="accent-lumen-500" checked={allOn} onChange={() => mine.forEach((c) => { if (allOn === selected.has(c.id)) onCheck(c.id); })} aria-label="Select all" />{t('bulk.all')}</label>
        <span className="tabular font-medium text-ink" aria-live="polite">{t('bulk.selected', { n })}</span>
        <button type="button" onClick={onCancel} className="ml-auto rounded-md px-1.5 py-0.5 text-ink-2 hover:bg-ink/[0.05]">{t('bulk.cancel')}</button>
      </div>
      <div className="flex flex-wrap gap-1">
        <button type="button" disabled={!n} onClick={() => onBulk(archived ? 'unarchive' : 'archive')} className={chip}>{t(archived ? 'bulk.unarchive' : 'bulk.archive')}</button>
        <select disabled={!n} value="" onChange={(e) => e.target.value && onBulk('move', { category: e.target.value })} aria-label="Move to category" className={chip}>
          <option value="">{t('bulk.move')}</option>
          {categories.map((c) => <option key={c} value={c}>{categoryLabel(c)}</option>)}
        </select>
        <button type="button" disabled={!n} onClick={() => onBulk('tag')} className={chip}>{t('bulk.tag')}</button>
        <button type="button" disabled={!n} onClick={() => onBulk('export')} className={chip}>{t('bulk.export')}</button>
        <button type="button" disabled={!n} onClick={() => onBulk('delete')} className={cn(chip, 'border-danger/30 text-danger hover:text-danger')}>{t('bulk.delete')}</button>
      </div>
    </div>
  );
}

// Everything beyond chatting, in one menu (the names stay the same for screen readers).
const EXPLORE = [
  ['/saved', 'Saved messages', Bookmark, 'Saved messages'],
  ['/learn', 'Learn', GraduationCap, 'Review, flashcards, quizzes, focus timer'],
  ['/time', 'Memory and time', History, 'Memory timeline, reminders, letters, digest, journal'],
  ['/brain', 'Second brain', Brain, 'Ask my past chats, knowledge base, smart folders'],
  ['/automations', 'Automations', Workflow, 'Scheduled prompts, workflows, agent mode'],
  ['/studio', 'Studio', Clapperboard, 'Live help, recorder, podcasts, pictures'],
  ['/india', 'For India', Lamp, 'Schemes, forms, letters and RTI, festivals'],
  ['/life', 'Life tools', Compass, 'Money, habits, trips, gifts, medicines'],
  ['/play', 'Play', Gamepad2, 'Daily challenge and leaderboards'],
  ['/modes', 'Modes', Star, 'Kids mode, simple mode, exam-day mode'],
  ['/grow', 'Grow', Rocket, 'Creator personas, website widget, school plan, Pro'],
  ['/community', 'Community', MessagesSquare, 'Prompt gallery, badges, ideas, what is new'],
  ['/trash', 'Trash', Trash2, 'Deleted chats, kept for 30 days'],
];

function ExploreMenu({ admin }) {
  return (
    <Dropdown.Root modal={false}>
      <Dropdown.Trigger asChild>
        <IconButton label="Explore" side="top"><LayoutGrid className="h-[18px] w-[18px]" /></IconButton>
      </Dropdown.Trigger>
      <Dropdown.Content align="start" side="top" className="w-72 p-1.5">
        <Dropdown.Label>Explore Lumen</Dropdown.Label>
        {EXPLORE.map(([href, name, Icon, hint]) => (
          <Dropdown.Item key={href} asChild>
            <a href={href} aria-label={name} className="items-start gap-2.5 py-2">
              <Icon aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-ink-3" />
              <span className="min-w-0"><span className="block font-medium">{name}</span><span className="block truncate text-xs text-ink-3">{hint}</span></span>
            </a>
          </Dropdown.Item>
        ))}
        {admin && (
          <>
            <Dropdown.Separator />
            <Dropdown.Item asChild><a href="/admin" aria-label="Admin dashboard" className="gap-2.5"><BarChart3 aria-hidden className="h-4 w-4 text-ink-3" />Admin dashboard</a></Dropdown.Item>
          </>
        )}
      </Dropdown.Content>
    </Dropdown.Root>
  );
}

const Section = ({ label, children }) => (
  <div className="mb-3">
    <h2 className="mb-1 flex items-center gap-1.5 px-3 text-2xs font-semibold uppercase tracking-wider text-ink-3">{label}</h2>
    <ul className="space-y-0.5">{children}</ul>
  </div>
);

export default function Sidebar({ chats, activeId, onSelect, onNew, onNewTemporary, temporaryActive, onAction, filter, onFilter, tags = [], categories = [], user, usage, onSignOut, onSettings, open, onClose, selecting = false, selected = new Set(), onCheck, onBulk, onStopSelecting, onStartSelecting, search, onSearch, collapsed = false, onCollapse }) {
  const { t } = useT();
  const [ownQ, setOwnQ] = useState('');
  const q = search ?? ownQ;
  const setQ = onSearch ?? setOwnQ;
  const left = usage?.limit == null ? null : Math.max(0, usage.limit - usage.used);
  const pick = (id) => { setQ(''); onSelect(id); };
  const mode = specialMode(user.settings);
  const pinned = chats.filter((c) => c.pinned);
  const rest = chats.filter((c) => !c.pinned);
  const item = (c) => <ChatItem key={c.id} chat={c} active={c.id === activeId} onSelect={onSelect} onAction={onAction} selecting={selecting && c.isOwner} checked={selected.has(c.id)} onCheck={onCheck} tagColors={user.settings?.tagColors ?? {}} />;
  const select = 'h-7 min-w-0 flex-1 cursor-pointer rounded-md border border-line bg-surface-2 px-1.5 text-ink-2 hover:border-line-strong';
  return (
    <>
      {open && <button aria-label="Close menu" className="fixed inset-0 z-30 animate-fade-in bg-stone-950/40 backdrop-blur-[1px] md:hidden" onClick={onClose} />}
      <aside data-sidebar aria-label="Sidebar"
        className={cn('fixed inset-y-0 left-0 z-40 flex w-[18rem] max-w-[86vw] flex-col border-r border-line bg-surface-1 transition-[transform,width,opacity] duration-slow ease-out md:static md:max-w-none md:translate-x-0',
          open ? 'translate-x-0 shadow-lg md:shadow-none' : '-translate-x-full',
          collapsed && 'md:w-0 md:overflow-hidden md:border-r-0 md:opacity-0')}
        inert={collapsed && !open ? true : undefined}>
        <div className="flex w-[18rem] max-w-full flex-1 flex-col overflow-hidden">
          <div className="flex h-14 shrink-0 items-center gap-1 px-3">
            <a href="/" aria-label="Lumen home" className="rounded-md px-1"><Logo size={26} /></a>
            <span className="flex-1" />
            {onCollapse && <IconButton label="Hide sidebar" className="hidden md:inline-flex" onClick={onCollapse}><PanelLeftClose className="h-[18px] w-[18px]" /></IconButton>}
          </div>
          <div className="space-y-2 px-3 pb-2">
            <div className="flex gap-1.5">
              <Button variant="secondary" onClick={onNew} className="h-9 flex-1 justify-start gap-2 px-3">
                <SquarePen aria-hidden className="h-4 w-4" />{t('sidebar.newChat').replace(/^\+\s*/, '')}
              </Button>
              {onNewTemporary && (
                <IconButton label="New temporary chat" variant={temporaryActive ? 'subtle' : 'secondary'} aria-pressed={Boolean(temporaryActive)} onClick={onNewTemporary}><Ghost className="h-4 w-4" /></IconButton>
              )}
            </div>
            <label className="relative block">
              <Search aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-3" />
              <input id="chat-search" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('sidebar.search')} aria-label="Search chats"
                className="h-9 w-full rounded-lg border border-line bg-surface-2 pl-8 pr-3 text-sm text-ink outline-none transition placeholder:text-ink-3 hover:border-line-strong focus:border-lumen-500 focus:shadow-ring" />
            </label>
            {!q && (
              <div className="flex items-center gap-1 text-xs">
                <select aria-label="Filter by category" value={filter.category} onChange={(e) => onFilter({ ...filter, category: e.target.value })} className={select}>
                  <option value="">{t('sidebar.allCategories')}</option>
                  {categories.map((c) => <option key={c} value={c}>{categoryLabel(c)}</option>)}
                </select>
                {(tags.length > 0 || filter.tag) && (
                  <select aria-label="Filter by tag" value={filter.tag} onChange={(e) => onFilter({ ...filter, tag: e.target.value })} className={select}>
                    <option value="">{t('sidebar.allTags')}</option>
                    {tags.map((x) => <option key={x.tag} value={x.tag}>#{x.tag} ({x.count})</option>)}
                  </select>
                )}
                <IconButton label={t('sidebar.archived').replace(/^\p{Extended_Pictographic}\s*/u, '')} size="icon-sm" aria-pressed={filter.archived} onClick={() => onFilter({ ...filter, archived: !filter.archived })}
                  className={cn('h-7 w-7 shrink-0', filter.archived && 'bg-lumen-500/10 text-lumen-700 dark:text-lumen-300')}><Archive className="h-4 w-4" /></IconButton>
                {onStartSelecting && chats.length > 0 && (
                  <IconButton label={t('sidebar.select')} size="icon-sm" aria-pressed={selecting} onClick={selecting ? onStopSelecting : onStartSelecting}
                    className={cn('h-7 w-7 shrink-0', selecting && 'bg-lumen-500/10 text-lumen-700 dark:text-lumen-300')}><CheckSquare className="h-4 w-4" /></IconButton>
                )}
              </div>
            )}
          </div>
          {selecting && !q && <div className="px-3"><BulkBar chats={chats} selected={selected} onCheck={onCheck} onBulk={onBulk} onCancel={onStopSelecting} categories={categories} archived={filter.archived} t={t} /></div>}
          <nav className="flex-1 overflow-y-auto px-3 pb-2 pt-1" aria-label="Chats" data-private>
            {q ? <SearchResults q={q} onSelect={pick} /> : (
              <>
                {chats.length === 0 && (
                  <div className="px-3 py-8 text-center">
                    <MessagesSquare aria-hidden className="mx-auto mb-2 h-5 w-5 text-ink-3" />
                    <p className="text-sm text-ink-2">{filter.archived ? t('sidebar.emptyArchived') : filter.category || filter.tag ? t('sidebar.emptyFilter') : t('sidebar.empty')}</p>
                  </div>
                )}
                {pinned.length > 0 && <Section label={<><Pin aria-hidden className="h-3 w-3" />Pinned</>}>{pinned.map(item)}</Section>}
                {rest.length > 0 && (pinned.length > 0 ? <Section label={filter.archived ? 'Archived' : 'Recent'}>{rest.map(item)}</Section> : <ul className="space-y-0.5">{rest.map(item)}</ul>)}
              </>
            )}
          </nav>
          <div className="shrink-0 border-t border-line p-3 text-sm">
            {usage && (
              <div className="mb-3 px-1" title={`Resets ${new Date(usage.resetsAt).toLocaleTimeString(dateLocale(), clockOpts({ hour: 'numeric', minute: '2-digit' }))}`}>
                <div className="mb-1.5 flex justify-between text-xs text-ink-3">
                  <span>{t('sidebar.messagesToday')}{usage.credits > 0 && <a href="/?settings=earn" className="ml-1 font-medium text-success" title="Earned messages, used after the daily limit">+{usage.credits} earned</a>}</span>
                  <span className="tabular">{usage.limit == null ? `${usage.used} · no limit${user.aiKey?.last4 ? ' (your key)' : ''}` : `${usage.used} / ${usage.limit}`}</span>
                </div>
                {usage.limit != null && (
                  <div className="h-1 overflow-hidden rounded-full bg-ink/10" role="progressbar" aria-label="Messages used today" aria-valuemin={0} aria-valuemax={usage.limit} aria-valuenow={usage.used}>
                    <div className={cn('h-full rounded-full transition-[width] duration-slow ease-out', left === 0 ? 'bg-danger' : 'bg-lumen-500')} style={{ width: `${Math.min(100, (usage.used / Math.max(1, usage.limit)) * 100)}%` }} />
                  </div>
                )}
              </div>
            )}
            <div className="flex items-center gap-2 px-1">
              <Avatar name={user.name} size={28} />
              <span className="min-w-0 flex-1 truncate font-medium text-ink">{user.name}</span>
              {user.role === 'admin' && <Badge tone="accent" className="px-1.5 text-2xs uppercase">admin</Badge>}
            </div>
            <div className="mt-2 flex items-center gap-0.5">
              {/* Phase W: kids mode and simple mode keep only what they need. */}
              {mode === 'kids' ? (
                <a href="/modes?tab=stories" aria-label="Bedtime stories" title="Bedtime stories" className="grid h-9 w-9 place-items-center rounded-lg text-ink-2 hover:bg-ink/[0.06] hover:text-ink"><Moon className="h-[18px] w-[18px]" /></a>
              ) : mode === 'elderly' ? (
                <a href="/modes?tab=simple" aria-label="Modes" title="Simple mode" className="grid h-9 w-9 place-items-center rounded-lg text-ink-2 hover:bg-ink/[0.06] hover:text-ink"><Star className="h-[18px] w-[18px]" /></a>
              ) : <ExploreMenu admin={user.role === 'admin'} />}
              <NotificationBell />
              {mode !== 'kids' && <IconButton label="Settings" onClick={onSettings}><Settings className="h-[18px] w-[18px]" /></IconButton>}
              <span className="flex-1" />
              <Button variant="ghost" size="sm" onClick={onSignOut} aria-label={t('sidebar.logout')} className="gap-1.5 text-ink-2"><LogOut aria-hidden className="h-4 w-4" />{t('sidebar.logout')}</Button>
            </div>
          </div>
        </div>
      </aside>
    </>
  );
}
