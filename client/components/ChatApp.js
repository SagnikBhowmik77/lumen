'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Activity, Archive, BarChart3, Bookmark, Brain, CheckSquare, Clapperboard, Columns2, Compass, Gamepad2, Ghost, GraduationCap, History, Keyboard, Lamp, LogOut, MessagesSquare, Rocket, Search, Settings, SquarePen, Star, SunMoon, Trash2, Workflow, X } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { getSocket } from '@/lib/socket';
import { applyTheme } from '@/lib/theme';
import Sidebar from './Sidebar';
import ChatView from './ChatView';
import dynamic from 'next/dynamic';
import { WhatsNewPopup } from './Community';
import { Kbd, Modal } from './ui';
import { registerServiceWorker } from '@/lib/push';
import { API_URL, getToken } from '@/lib/api';
import { t } from '@/lib/i18n';
// Phase P: Settings and the command palette load only when opened.
const SettingsDialog = dynamic(() => import('./SettingsDialog'), { ssr: false });
const CommandPalette = dynamic(() => import('./CommandPalette'), { ssr: false });

// Does a chat belong in the list as currently filtered (archived view, category, tag)?
const fits = (chat, f) => Boolean(chat.archived) === f.archived && (!f.category || chat.category === f.category) && (!f.tag || Boolean(chat.tags?.includes(f.tag)));
const NO_FILTER = { archived: false, category: '', tag: '' };
// Temporary chats and side threads never go in the list.
const listable = (chat) => !chat.temporary && !chat.threadOf;

// Upsert a chat summary into the list and keep it ordered: pinned first, then most recent.
// A chat that no longer fits the filter (archived, recategorised, untagged) leaves the list.
function mergeChat(list, chat, filter = NO_FILTER) {
  if (!fits(chat, filter) || !listable(chat)) return list.filter((c) => c.id !== chat.id);
  const old = list.find((c) => c.id === chat.id);
  const next = [{ ...old, ...chat, isOwner: old?.isOwner ?? chat.isOwner }, ...list.filter((c) => c.id !== chat.id)];
  return next.sort((a, b) => (Number(b.pinned) - Number(a.pinned)) || (new Date(b.lastMessageAt) - new Date(a.lastMessageAt)));
}

const SHORTCUTS = [
  ['Ctrl + K', 'Command palette: every action, any chat, search'],
  ['Ctrl + Shift + O', 'New chat'],
  ['Esc', 'Stop the reply being written / close a dialog'],
  ['Enter', 'Send · Shift + Enter for a new line'],
  ['/', 'Saved prompts (at the start of the message box)'],
  ['?', 'This list'],
];

function ShortcutsDialog({ onClose }) {
  return (
    <Modal open onOpenChange={(o) => { if (!o) onClose(); }} title="Keyboard shortcuts" size="sm">
      <dl className="space-y-2.5 text-sm">
        {SHORTCUTS.map(([keys, what]) => (
          <div key={keys} className="flex items-start justify-between gap-4">
            <dt className="flex shrink-0 gap-1">{keys.split(' + ').map((k) => <Kbd key={k}>{k}</Kbd>)}</dt>
            <dd className="text-right text-ink-2">{what}</dd>
          </div>
        ))}
      </dl>
    </Modal>
  );
}

// Switching chats cross-fades (View Transitions) where the browser supports it and motion is welcome.
function withTransition(update) {
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.classList.contains('reduce-motion') || document.documentElement.classList.contains('low-data');
  if (!document.startViewTransition || calm) { update(); return; }
  document.startViewTransition(() => { flushSync(update); });
}

// The desktop sidebar can be hidden; remembered on this device.
function useCollapsed() {
  const [collapsed, setCollapsed] = useState(false);
  useEffect(() => { try { setCollapsed(localStorage.getItem('lumen.sidebar') === 'hidden'); } catch { /* ignore */ } }, []);
  const set = (v) => { setCollapsed(v); try { localStorage.setItem('lumen.sidebar', v ? 'hidden' : 'shown'); } catch { /* ignore */ } };
  return [collapsed, set];
}

export default function ChatApp() {
  const { user, signOut, setUser } = useAuth();
  const [chats, setChats] = useState([]);
  const [activeId, setActiveId] = useState(null);
  const [temporaryNew, setTemporaryNew] = useState(false);
  const [usage, setUsage] = useState(null);
  const [personas, setPersonas] = useState([]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState('general');
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [options, setOptions] = useState(null);
  const [filter, setFilter] = useState(NO_FILTER);
  const [tags, setTags] = useState([]);
  // Phase P: command palette, chat selection (bulk actions), side-by-side chat, sidebar search text.
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState(() => new Set());
  const [splitId, setSplitId] = useState(null);
  const [splitPicking, setSplitPicking] = useState(false);
  const [search, setSearch] = useState('');
  const [collapsed, setCollapsed] = useCollapsed();
  const openMenu = () => { if (window.matchMedia('(min-width: 768px)').matches) setCollapsed(false); else setMenuOpen(true); };
  // Phones: swipe right from the left edge opens the chat list; swipe left closes it.
  const swipe = useRef(null);
  const onTouchStart = (e) => { const t0 = e.touches[0]; swipe.current = (menuOpen || t0.clientX < 28) ? { x: t0.clientX, y: t0.clientY } : null; };
  const onTouchEnd = (e) => {
    const s0 = swipe.current; swipe.current = null;
    if (!s0 || window.matchMedia('(min-width: 768px)').matches) return;
    const t1 = e.changedTouches[0]; const dx = t1.clientX - s0.x; const dy = Math.abs(t1.clientY - s0.y);
    if (dy > 50) return;
    if (!menuOpen && dx > 60) { setMenuOpen(true); navigator.vibrate?.(8); }
    else if (menuOpen && dx < -60) setMenuOpen(false);
  };
  const lang = user.settings?.uiLanguage ?? 'en';
  const filterRef = useRef(filter);
  filterRef.current = filter;
  // The chat on screen (to delete a temporary chat when you leave it).
  const activeChat = useRef(null);
  const onActiveChat = useCallback((chat) => { activeChat.current = chat; }, []);

  const refreshUsage = useCallback(() => api('/api/ai/usage').then((r) => setUsage(r.usage)).catch(() => {}), []);
  const refreshTags = useCallback(() => api('/api/chats/tags').then((r) => setTags(r.tags)).catch(() => {}), []);
  const refreshPersonas = useCallback(() => api('/api/personas').then((r) => setPersonas(r.personas)).catch(() => {}), []);

  useEffect(() => { applyTheme(user.settings?.theme ?? 'system'); }, [user.settings?.theme]);
  // The service worker makes Lumen installable and shows push notifications (only if turned on).
  useEffect(() => { registerServiceWorker(); }, []);
  useEffect(() => {
    refreshUsage();
    refreshPersonas();
    refreshTags();
    api('/api/ai/options').then(setOptions).catch(() => {});
    // Opened with ?chat=<id> (Saved page, notifications, links): open that chat.
    // ?settings=<tab> (e.g. from an "earned messages" notification) opens Settings on that tab.
    const tabLink = new URLSearchParams(window.location.search).get('settings');
    if (tabLink) { setSettingsTab(tabLink); setSettingsOpen(true); }
    const fromLink = new URLSearchParams(window.location.search).get('chat');
    if (/^[a-f\d]{24}$/.test(fromLink ?? '')) setActiveId(fromLink);
  }, [refreshUsage, refreshPersonas, refreshTags]);
  useEffect(() => {
    let live = true;
    const params = new URLSearchParams({ limit: '100' });
    if (filter.archived) params.set('archived', 'true');
    if (filter.category) params.set('category', filter.category);
    if (filter.tag) params.set('tag', filter.tag);
    api(`/api/chats?${params}`).then((r) => { if (live) setChats(r.chats); }).catch(() => {});
    return () => { live = false; };
  }, [filter]);

  // Sidebar updates from any device: new titles, new order, removed from a room.
  useEffect(() => {
    const socket = getSocket();
    const onUpdated = ({ chat }) => setChats((list) => mergeChat(list, chat, filterRef.current));
    const onTitle = ({ chatId, title }) => setChats((list) => list.map((c) => (c.id === chatId ? { ...c, title } : c)));
    const onRemoved = ({ chatId }) => {
      setChats((list) => list.filter((c) => c.id !== chatId));
      setActiveId((id) => (id === chatId ? null : id));
    };
    socket.on('chat:updated', onUpdated);
    socket.on('chat:title', onTitle);
    socket.on('room:removed', onRemoved);
    return () => { socket.off('chat:updated', onUpdated); socket.off('chat:title', onTitle); socket.off('room:removed', onRemoved); };
  }, []);

  // keepTemporary: moving between a temporary chat and its side thread is not leaving it.
  const select = (id, { temporary = false, messageId = null, keepTemporary = false } = {}) => {
    // "Pick a chat for the right side": the chat picked goes on the right instead.
    if (splitPicking && id) { setSplitId(id); setSplitPicking(false); setMenuOpen(false); return; }
    const c = activeChat.current;
    // Leaving a temporary chat deletes it (a clean-up job removes any left behind after 24 h).
    if (!keepTemporary && c?.temporary && c.id !== id) api(`/api/chats/${c.id}`, { method: 'DELETE' }).catch(() => {});
    // Keep the address bar in step; a message anchor scrolls to that message once the chat loads.
    window.history.replaceState(null, '', id ? `/?chat=${id}${messageId ? `#m-${messageId}` : ''}` : '/');
    withTransition(() => { setTemporaryNew(temporary); setActiveId(id); setMenuOpen(false); });
  };
  const patchChat = async (id, body) => {
    const r = await api(`/api/chats/${id}`, { method: 'PATCH', body });
    setChats((list) => mergeChat(list, r.chat, filterRef.current));
    if (body.tags) refreshTags();
    return r.chat;
  };

  // Shortcuts: Ctrl+K search, Ctrl+Shift+O new chat, ? the list (when not typing).
  useEffect(() => {
    const onKey = (e) => {
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((o) => !o);
      } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'o') {
        e.preventDefault();
        select(null);
        requestAnimationFrame(() => document.getElementById('composer-input')?.focus());
      } else if (e.key === '?' && !typing) {
        e.preventDefault();
        setShortcutsOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // The ⋯ menu on a chat.
  async function onAction(action, chat) {
    try {
      if (action === 'rename') {
        const title = window.prompt('Rename chat', chat.title);
        if (title && title.trim() && title.trim() !== chat.title) await patchChat(chat.id, { title: title.trim() });
      } else if (action === 'pin') {
        await patchChat(chat.id, { pinned: !chat.pinned });
      } else if (action === 'archive') {
        await patchChat(chat.id, { archived: !chat.archived });
      } else if (action === 'tags') {
        const text = window.prompt('Tags, separated by commas (e.g. work, ideas). Leave empty to remove all.', (chat.tags ?? []).join(', '));
        if (text === null) return;
        const next = [...new Set(text.split(',').map((t) => t.trim().toLowerCase()).filter(Boolean))];
        await patchChat(chat.id, { tags: next });
      } else if (action === 'split') {
        setSplitId(chat.id);
      } else if (action === 'delete' || action === 'leave') {
        const question = action === 'delete' ? `Move "${chat.title}" to the trash? You can restore it from Trash for 30 days.` : `Leave the room "${chat.title}"?`;
        if (!window.confirm(question)) return;
        if (action === 'delete') await api(`/api/chats/${chat.id}`, { method: 'DELETE' });
        else await api(`/api/chats/${chat.id}/room/members/${user.id}`, { method: 'DELETE' });
        setChats((list) => list.filter((c) => c.id !== chat.id));
        if (activeId === chat.id) setActiveId(null);
        if (splitId === chat.id) setSplitId(null);
      }
    } catch (err) {
      window.alert(err.message);
    }
  }

  const toggleSelected = (id) => setSelected((old) => { const next = new Set(old); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  const stopSelecting = () => { setSelecting(false); setSelected(new Set()); };
  async function onBulk(action, extra = {}) {
    const ids = [...selected];
    if (!ids.length) return;
    try {
      if (action === 'delete' && !window.confirm(t(lang, 'bulk.confirmDelete', { n: ids.length }))) return;
      let body = { ids, action, ...extra };
      if (action === 'tag') {
        const tag = window.prompt('Tag to add to the selected chats');
        if (!tag?.trim()) return;
        body = { ...body, tag: tag.trim() };
      }
      if (action === 'export') {
        const res = await fetch(`${API_URL}/api/chats/bulk`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${getToken()}` }, body: JSON.stringify(body) });
        if (!res.ok) throw new Error('Export failed');
        const blob = await res.blob();
        const name = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '')?.[1] ?? 'lumen-chats.md';
        const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name });
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
        return;
      }
      await api('/api/chats/bulk', { method: 'POST', body });
      if (action === 'delete' || action === 'archive' || action === 'unarchive' || (action === 'move' && filterRef.current.category)) {
        setChats((list) => list.filter((c) => !selected.has(c.id)));
        if (selected.has(activeId)) select(null);
      } else {
        setFilter((old) => ({ ...old })); // reload the list with the new categories / tags
      }
      if (action === 'tag') refreshTags();
      stopSelecting();
    } catch (err) {
      window.alert(err.message);
    }
  }

  // Phase P: everything the palette can do (labels follow the app language).
  const go = (href) => () => { window.location.assign(href); };
  const tab = (id) => () => { setSettingsTab(id); setSettingsOpen(true); };
  const A = (key) => t(lang, key);
  const paletteActions = [
    { id: 'new', group: A('palette.actions'), icon: SquarePen, label: A('cmd.newChat'), keys: 'Ctrl+Shift+O', run: () => { select(null); requestAnimationFrame(() => document.getElementById('composer-input')?.focus()); } },
    { id: 'temp', group: A('palette.actions'), icon: Ghost, label: A('cmd.newTemporary'), keywords: 'incognito private', run: () => select(null, { temporary: true }) },
    { id: 'select', group: A('palette.actions'), icon: CheckSquare, label: A('cmd.select'), keywords: 'bulk delete archive export move tag', run: () => { setSelecting(true); setMenuOpen(true); } },
    { id: 'split', group: A('palette.actions'), icon: Columns2, label: A('cmd.split'), keywords: 'split side by side two', run: () => { setSplitPicking(true); setMenuOpen(true); } },
    { id: 'closeSplit', group: A('palette.actions'), icon: X, label: A('cmd.closeSplit'), hidden: !splitId, run: () => setSplitId(null) },
    { id: 'archived', group: A('palette.actions'), icon: Archive, label: filter.archived ? A('cmd.allChats') : A('cmd.archived'), run: () => setFilter({ ...NO_FILTER, archived: !filter.archived }) },
    { id: 'theme', group: A('palette.actions'), icon: SunMoon, label: A('cmd.theme'), keywords: 'dark light mode', run: async () => {
      const dark = document.documentElement.classList.contains('dark');
      const r = await api('/api/me/settings', { method: 'PATCH', body: { theme: dark ? 'light' : 'dark' } }).catch(() => null);
      if (r?.user) setUser(r.user); else applyTheme(dark ? 'light' : 'dark');
    } },
    { id: 'search', group: A('palette.search'), icon: Search, label: A('palette.searchMessages'), keywords: 'find', run: (q = '') => { setSearch(typeof q === 'string' ? q : ''); setMenuOpen(true); requestAnimationFrame(() => document.getElementById('chat-search')?.focus()); } },
    { id: 'shortcuts', group: A('palette.actions'), icon: Keyboard, label: A('cmd.shortcuts'), run: () => setShortcutsOpen(true) },
    ...[['brain', '/brain', Brain], ['automations', '/automations', Workflow], ['studio', '/studio', Clapperboard], ['india', '/india', Lamp], ['life', '/life', Compass], ['play', '/play', Gamepad2], ['modes', '/modes', Star], ['grow', '/grow', Rocket], ['learn', '/learn', GraduationCap], ['time', '/time', History], ['community', '/community', MessagesSquare], ['saved', '/saved', Bookmark], ['trash', '/trash', Trash2], ['status', '/status', Activity]]
      .map(([k, href, icon]) => ({ id: `go-${k}`, group: A('palette.go'), icon, label: A(`page.${k}`), run: go(href) })),
    { id: 'go-admin', group: A('palette.go'), icon: BarChart3, label: A('page.admin'), hidden: user.role !== 'admin', run: go('/admin') },
    ...['general', 'appearance', 'accessibility', 'security', 'family', 'earn', 'voice', 'personas', 'memory', 'prompts', 'notifications', 'aikey', 'developers']
      .map((id) => ({ id: `set-${id}`, group: A('palette.settings'), icon: Settings, label: `${A('settings.title')}: ${A(`settings.${id}`)}`, keywords: id, run: tab(id) })),
    { id: 'signout', group: A('palette.actions'), icon: LogOut, label: A('cmd.signOut'), run: signOut },
  ];
  const paletteChats = chats.map((c) => ({ ...c, open: () => select(c.id) }));

  return (
    <div className="app-shell flex h-full overflow-hidden bg-bg" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
      <Sidebar
        chats={chats} activeId={activeId} onSelect={(id) => select(id)} onNew={() => select(null)} onAction={onAction}
        onNewTemporary={() => select(null, { temporary: true })} temporaryActive={temporaryNew && !activeId}
        filter={filter} onFilter={setFilter} tags={tags} categories={options?.categories ?? []}
        user={user} usage={usage} onSignOut={signOut} onSettings={() => setSettingsOpen(true)}
        open={menuOpen} onClose={() => { setMenuOpen(false); setSplitPicking(false); }}
        selecting={selecting} selected={selected} onCheck={toggleSelected} onBulk={onBulk} onStopSelecting={stopSelecting} onStartSelecting={() => setSelecting(true)}
        search={search} onSearch={setSearch}
        collapsed={collapsed} onCollapse={() => setCollapsed(true)}
      />
      <ChatView onNewTemporary={() => select(null, { temporary: true })}
        chatId={activeId}
        user={user}
        personas={personas}
        options={options}
        temporaryNew={temporaryNew}
        onPatchChat={patchChat}
        onOpenMenu={openMenu}
        sidebarCollapsed={collapsed}
        onChatCreated={(chat) => {
          if (listable(chat)) {
            // A new chat goes into the list; if the list is filtered to something else, show all chats.
            if (fits(chat, filterRef.current)) setChats((list) => mergeChat(list, chat, filterRef.current));
            else setFilter(NO_FILTER);
          }
          window.history.replaceState(null, '', `/?chat=${chat.id}`);
          setActiveId(chat.id);
        }}
        onOpenChat={(id, messageId) => select(id, { messageId, keepTemporary: true })}
        onForked={(chat) => { setChats((list) => mergeChat(list, chat, filterRef.current)); select(chat.id); }}
        onActiveChat={onActiveChat}
        onDeleted={(id) => { activeChat.current = null; setChats((list) => list.filter((c) => c.id !== id)); select(null); }}
        onReplyDone={refreshUsage}
      />
      {splitPicking && (
        <div role="status" className="fixed bottom-24 left-1/2 z-40 flex -translate-x-1/2 animate-fade-up items-center gap-2 rounded-full bg-stone-900 px-4 py-2 text-sm text-stone-50 shadow-lg dark:bg-stone-100 dark:text-stone-900">
          <Columns2 aria-hidden className="h-4 w-4" />{t(lang, 'chat.splitHint')} <button type="button" className="ml-2 underline" onClick={() => setSplitPicking(false)}>{t(lang, 'bulk.cancel')}</button>
        </div>
      )}
      {splitId && (
        <div className="hidden min-w-0 flex-1 lg:flex">
          <ChatView onNewTemporary={() => select(null, { temporary: true })}
            side onCloseSide={() => setSplitId(null)}
            chatId={splitId} user={user} personas={personas} options={options}
            onPatchChat={patchChat} onOpenMenu={() => setMenuOpen(true)}
            onChatCreated={(chat) => setSplitId(chat.id)}
            onOpenChat={(id) => setSplitId(id)}
            onForked={(chat) => { setChats((list) => mergeChat(list, chat, filterRef.current)); setSplitId(chat.id); }}
            onActiveChat={() => {}}
            onDeleted={(id) => { setChats((list) => list.filter((c) => c.id !== id)); setSplitId(null); }}
            onReplyDone={refreshUsage}
          />
        </div>
      )}
      {paletteOpen && <CommandPalette actions={paletteActions} chats={paletteChats} lang={lang} onClose={() => setPaletteOpen(false)} />}
      <WhatsNewPopup />
      {settingsOpen && <SettingsDialog open={settingsOpen} onClose={() => { setSettingsOpen(false); setSettingsTab('general'); }} initialTab={settingsTab} personas={personas} onPersonasChanged={refreshPersonas} />}
      {shortcutsOpen && <ShortcutsDialog onClose={() => setShortcutsOpen(false)} />}
    </div>
  );
}
