'use client';
import Onboarding from './Onboarding';
import { AccountBanners, ConsentGate } from './AccountGates';
import { QUICK_ACTIONS } from './PreferencePanels';
import VoiceOverlay from './VoiceOverlay';
import { playSound } from '@/lib/delight';
import { Maximize2 } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { ask, getSocket } from '@/lib/socket';
import Message from './Message';
import Composer from './Composer';
import {
  ArrowLeft, BookA, CornerUpLeft, Drama, FileUp, Ghost, Globe, Headphones, ImagePlus, ListOrdered, MessageCircleQuestion, PanelLeft, Pin, SlidersHorizontal,
  Swords, Users, X,
} from 'lucide-react';
import { Avatar, Button, IconButton, colorFor, cn, useSpotlight } from './ui';
import Orb from './Orb';
import { canListen, canSpeak, listen, speak, speechLang, stopSpeaking } from '@/lib/voice';
import { trackEvent } from '@/lib/api';
import { BotAvatar, SeasonBanner, useMedia } from './AppearancePanels';
import { prefersReducedMotion } from '@/lib/appearance';
import DocumentsBar from './DocumentsBar';
import ChatMenu from './ChatMenu';
import dynamic from 'next/dynamic';

// Phase P: the canvas and the room dialog load when opened.
const CanvasPanel = dynamic(() => import('./CanvasPanel'), { ssr: false });
const RoomDialog = dynamic(() => import('./RoomDialog'), { ssr: false });
import { imageUrl, isImageFile, uploadImage } from '@/lib/images';
import { useSite } from '@/lib/site';
import { categoryLabel } from '@/lib/categories';
import { DuelDialog, ModeDialog, ModeStrip } from './ModeTools';
import { ReminderOffer } from './TimeTools';
import { BillDialog, RoomBar, RoomHeader, SKIPPED_TEXT, TodosPanel } from './RoomTools';
import { GamesPanel } from './GamesPanel';
import { ModeBanner } from './ModeBanner';
import { specialMode, startersFor } from '@/lib/special';
import { QueueOffer, QueuedChip } from './QuotaTools';
import { useT } from '@/lib/i18n';
import { takeShared } from '@/lib/shareInbox';
import { AskedBeforeCard, RelatedChats, askedBefore } from './BrainTools';

// Phase I: "remind me / message me …" in English, Bengali or Hindi (also Banglish and Hinglish).
const REMIND = /\b(remind me|message me|text me|ping me|nudge me)\b|মনে করিয়ে|মনে করাবে|मुझे याद|याद दिला|yaad dila|mone koriye/i;

// Puts a message into the visible conversation. Already there: updated. A new version of a shown
// message (same parent and role, e.g. Regenerate) replaces it and everything after it. Else appended.
function place(list, m) {
  const i = list.findIndex((x) => x.id === m.id);
  if (i >= 0) return list.map((x, j) => (j === i ? { ...x, ...m } : x));
  const sibling = list.findIndex((x) => x.parent === m.parent && x.role === m.role);
  if (sibling >= 0) return [...list.slice(0, sibling), m];
  return [...list, m];
}

const STARTERS = ['Explain recursion with a simple example', 'Plan a 3-day trip to Darjeeling', 'বাংলায় একটা ছোট গল্প লেখো', 'Help me write a polite leave application'];
const draftKey = (id) => `lumen.draft.${id ?? 'new'}`;
const readDraft = (id) => { try { return localStorage.getItem(draftKey(id)) ?? ''; } catch { return ''; } };
const TEXT_FILE = /\.(txt|md|csv|json|log|tsv|xml|html?|js|py|java|c|cpp|ts)$/i;
const scrollToMessage = (id) => {
  const el = document.getElementById(`m-${id}`);
  if (!el) return false;
  el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  el.classList.add('ring-2', 'ring-lumen-400', 'rounded-xl');
  setTimeout(() => el.classList.remove('ring-2', 'ring-lumen-400', 'rounded-xl'), 1600);
  return true;
};

export default function ChatView({
  chatId, user, personas = [], options, onPatchChat, onOpenMenu, onChatCreated, onReplyDone,
  temporaryNew = false, onOpenChat, onForked, onActiveChat, onDeleted, onNewTemporary,
  // Phase P: shown as the right-hand chat of the side-by-side view (with a close button).
  side = false, onCloseSide, sidebarCollapsed = false,
}) {
  const spot = useSpotlight();
  // Sent but not yet confirmed: shown at once (dimmed), replaced when the server has it.
  const [pendingSends, setPendingSends] = useState([]);
  const { t: tr } = useT();
  const [chat, setChat] = useState(null);
  const [messages, setMessages] = useState([]);
  const [pins, setPins] = useState([]);
  const [replyingId, setReplyingId] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(false);
  const [draft, setDraftState] = useState('');
  const [attachments, setAttachments] = useState([]);
  const [images, setImages] = useState([]);
  const [askedMatch, setAskedMatch] = useState(null);
  const [webSearch, setWebSearch] = useState(false);
  const [canvasId, setCanvasId] = useState(null);
  const [roomOpen, setRoomOpen] = useState(false);
  const [navOpen, setNavOpen] = useState(false);
  const [pinsOpen, setPinsOpen] = useState(false);
  const [present, setPresent] = useState([]);
  const [presenceCue, setPresenceCue] = useState(null);
  useEffect(() => { if (!presenceCue) return undefined; const t = setTimeout(() => setPresenceCue(null), 3500); return () => clearTimeout(t); }, [presenceCue]);
  const [selAsk, setSelAsk] = useState(null);
  const [dragging, setDragging] = useState(false);
  // Phase G: chat modes (a new chat's mode is kept until it is created), persona duel.
  const [modeOpen, setModeOpen] = useState(false);
  const [duelOpen, setDuelOpen] = useState(false);
  const [pendingMode, setPendingMode] = useState(null);
  const [reminderOffer, setReminderOffer] = useState(null);
  // Phase K: a message that hit the limit can be sent when it resets.
  const [queueOffer, setQueueOffer] = useState(null);
  const [queuedKey, setQueuedKey] = useState(0);
  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  // Phase J: group room tools.
  const [anonymous, setAnonymous] = useState(false);
  const [todosOpen, setTodosOpen] = useState(false);
  const [billOpen, setBillOpen] = useState(false);
  const [gamesOpen, setGamesOpen] = useState(false); // phase V
  const [roomPeople, setRoomPeople] = useState([]);
  const [roomInfo, setRoomInfo] = useState(null);
  const [roomLang, setRoomLangState] = useState('');
  const { feature } = useSite();
  // Category picked before the first message of a new chat.
  const [newCategory, setNewCategory] = useState('general');
  const current = useRef(chatId);
  const createdHere = useRef(null);
  const bottom = useRef(null);
  const botName = user.settings?.botName || 'Lumen';
  // Phase M: with reduced motion, replies appear without the smooth typing effect.
  const speed = prefersReducedMotion(user.settings?.accessibility?.reducedMotion) ? 'fast' : (user.settings?.streamSpeed ?? 'natural');
  const media = useMedia();
  const wallpaper = user.settings?.appearance?.wallpaper ?? 'none';
  // Phase M: suggestions for an empty chat from my own use, and what screen readers hear.
  const [starters, setStarters] = useState(null);
  const [announcement, setAnnouncement] = useState('');
  const announceMode = useRef('summary');
  announceMode.current = user.settings?.accessibility?.announce ?? 'summary';
  const speedRef = useRef(speed);
  speedRef.current = speed;
  const lang = speechLang(user.settings?.language);
  const autoRead = useRef(false);
  autoRead.current = Boolean(user.settings?.voice?.autoRead) || specialMode(user.settings) === 'elderly'; // phase W: simple mode reads replies aloud
  const voiceSet = user.settings?.voice;
  const listenLang = voiceSet?.listenLang || lang;
  // Mixed Bengali/Hindi/English replies are read part by part, each with the voice chosen for it.
  const readAloud = useCallback((text, onEnd) => speak(text, {
    lang, rate: voiceSet?.rate ?? 1, voiceName: voiceSet?.voiceName ?? '', voices: voiceSet?.voices ?? {}, onEnd,
  }), [lang, voiceSet]);

  // Phase J: a room (people besides the owner): its member names, and my reading language for it.
  const inRoom = Boolean(chat?.room?.enabled && chat.room.memberCount > 0);
  useEffect(() => {
    if (!inRoom || !chat?.id) { setRoomPeople([]); setRoomInfo(null); return; }
    api(`/api/chats/${chat.id}/room`).then((r) => { setRoomInfo(r.room); setRoomPeople([r.room.owner.name, ...r.room.members.map((x) => x.name)]); }).catch(() => {});
    try { setRoomLangState(localStorage.getItem(`lumen.roomlang.${chat.id}`) ?? ''); } catch { /* private mode */ }
  }, [inRoom, chat?.id, chat?.room?.memberCount, chat?.room?.settings]);
  const setRoomLang = (v) => { setRoomLangState(v); try { if (v) localStorage.setItem(`lumen.roomlang.${chat.id}`, v); else localStorage.removeItem(`lumen.roomlang.${chat.id}`); } catch { /* private mode */ } };

  // Phase E: hands-free conversation. Listen -> send what was heard -> read the reply aloud ->
  // listen again, until Stop (or three silent turns in a row).
  const [handsFree, setHandsFree] = useState(null); // null | 'listening' | 'thinking' | 'speaking'
  const [voiceFull, setVoiceFull] = useState(false);
  const handsFreeOn = useRef(false);
  const stopHearing = useRef(null);
  const silent = useRef(0);
  const sendRef = useRef(null);
  const hear = useRef(null);
  const endHandsFree = useCallback((why = '') => {
    handsFreeOn.current = false;
    stopHearing.current?.();
    stopSpeaking();
    setHandsFree(null);
    if (why) setNotice(why);
  }, []);
  hear.current = () => {
    if (!handsFreeOn.current) return;
    setHandsFree('listening');
    let heard = '';
    stopHearing.current = listen({
      lang: listenLang,
      onText: (t) => { heard = t; },
      onError: (code) => { if (code === 'not-allowed' || code === 'service-not-allowed') endHandsFree('Microphone access was blocked, so hands-free stopped.'); },
      onEnd: async () => {
        if (!handsFreeOn.current) return;
        if (!heard.trim()) {
          silent.current += 1;
          if (silent.current >= 3) endHandsFree('Hands-free stopped after a quiet while.');
          else hear.current();
          return;
        }
        silent.current = 0;
        setHandsFree('thinking');
        const ok = await sendRef.current?.(heard.trim(), []);
        if (!ok) endHandsFree();
      },
    });
  };
  const startHandsFree = () => {
    trackEvent('hands_free');
    handsFreeOn.current = true;
    silent.current = 0;
    hear.current();
  };
  useEffect(() => () => { handsFreeOn.current = false; stopHearing.current?.(); }, []);
  // Opening another chat ends it; the chat just created by speaking the first question does not.
  useEffect(() => { if (handsFreeOn.current && createdHere.current !== chatId) endHandsFree(); }, [chatId, endHandsFree]);

  // Drafts are kept per chat, so a half-typed message survives a refresh or switching chats.
  const setDraft = useCallback((value) => {
    setDraftState(value);
    try {
      if (value) localStorage.setItem(draftKey(current.current), value);
      else localStorage.removeItem(draftKey(current.current));
    } catch { /* private mode */ }
  }, []);

  const load = useCallback(async (id) => {
    setLoading(true);
    try {
      const view = await api(`/api/chats/${id}`);
      if (current.current !== id) return;
      setChat(view.chat);
      setMessages(view.messages);
      setPins(view.pins ?? []);
      const joined = await ask('chat:join', { chatId: id });
      setReplyingId(joined.ok && joined.replying ? view.messages.at(-1)?.id ?? null : null);
      // Opened from a link to one message (Saved page, notification): go to it.
      const target = window.location.hash.match(/^#m-([a-f\d]{24})$/)?.[1];
      if (target) setTimeout(() => scrollToMessage(target), 150);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    current.current = chatId;
    setError('');
    setNotice('');
    setPresent([]);
    setNavOpen(false);
    setAttachments([]);
    setImages([]);
    setAskedMatch(null);
    setWebSearch(false);
    setCanvasId(null);
    setDraftState(readDraft(chatId));
    if (!chatId) {
      setChat(null); setMessages([]); setPins([]); setReplyingId(null); setNewCategory('general');
      // Phase P: an image shared from another app is attached to the new chat.
      const shared = side ? null : takeShared();
      if (shared?.files?.length) setTimeout(() => onDrop({ preventDefault() {}, dataTransfer: { files: shared.files } }), 0);
      return;
    }
    // Just created by sending from here: it is already on screen (only this once; coming back to it
    // later from another chat loads it like any other).
    if (createdHere.current === chatId) { createdHere.current = null; return; }
    load(chatId);
  }, [chatId, load]);

  useEffect(() => { onActiveChat?.(chat); }, [chat, onActiveChat]);

  // Live events for the open chat.
  useEffect(() => {
    const s = getSocket();
    const mine = (p) => p.chatId === current.current;
    const handlers = {
      'message:new': (p) => { if (mine(p)) setMessages((l) => place(l, p.message)); },
      'reply:start': (p) => {
        if (!mine(p)) return;
        setMessages((l) => place(l, p.message));
        setReplyingId(p.message.id);
        if (announceMode.current !== 'off') setAnnouncement(`${botName} is replying…`);
      },
      // "Instant" shows the reply only when it is complete.
      'reply:delta': (p) => { if (mine(p) && speedRef.current !== 'instant') setMessages((l) => l.map((m) => (m.id === p.messageId ? { ...m, content: (m.content || '') + p.text } : m))); },
      'reply:done': (p) => {
        if (!mine(p)) return;
        playSound(p.message.status === 'error' ? 'error' : 'reply');
        // Chips can arrive just before reply:done; don't let its (chip-less) copy wipe them.
        setMessages((l) => {
          const old = l.find((x) => x.id === p.message.id);
          const keep = old?.suggestions?.length && !p.message.suggestions?.length;
          return place(l, keep ? { ...p.message, suggestions: old.suggestions } : p.message);
        });
        setReplyingId(null);
        onReplyDone?.();
        if (announceMode.current !== 'off' && p.message.content) {
          const plain = p.message.content.replace(/```[\s\S]*?```/g, ' (code) ').replace(/[*_#>|`]/g, '').replace(/\s+/g, ' ').trim();
          setAnnouncement(`${botName} replied: ${announceMode.current === 'full' ? plain : plain.slice(0, 220)}`);
        }
        // Phase K: the free AI quota ran out on this reply: offer to send the question at reset.
        if (p.message.status === 'error' && p.message.error?.code === 'ai_quota_exhausted') {
          const q = messagesRef.current.find((x) => x.id === p.message.parent);
          if (q?.content) setQueueOffer({ chatId: p.chatId, content: q.content, code: 'ai_quota_exhausted' });
        }
        if (handsFreeOn.current) {
          if (p.message.status !== 'complete' || !p.message.content) { hear.current(); return; }
          setHandsFree('speaking');
          readAloud(p.message.content, () => { if (handsFreeOn.current) hear.current(); });
        } else if (autoRead.current && p.message.status === 'complete') readAloud(p.message.content);
      },
      'reply:suggestions': (p) => { if (mine(p)) setMessages((l) => l.map((m) => (m.id === p.messageId ? { ...m, suggestions: p.suggestions } : m))); },
      'message:reactions': (p) => { if (mine(p)) setMessages((l) => l.map((m) => (m.id === p.messageId ? { ...m, reactions: p.reactions } : m))); },
      'chat:title': (p) => { if (mine(p)) setChat((c) => (c ? { ...c, title: p.title } : c)); },
      // New title, counts, documents: keep the header in step (isOwner is per person, so keep ours).
      'chat:updated': ({ chat: c }) => { if (c.id === current.current) setChat((old) => ({ ...old, ...c, isOwner: old?.isOwner ?? c.isOwner })); },
      'chat:branch': (p) => { if (mine(p)) load(p.chatId); },
      // Who has this chat open right now (group rooms).
      'room:presence': (p) => {
        if (!mine(p)) return;
        setPresent((old) => {
          // A short cue when someone else arrives or leaves (not on the first list for this chat).
          if (old.length) {
            const was = new Set(old.map((x) => x.id)); const now = new Set(p.people.map((x) => x.id));
            const came = p.people.find((x) => !was.has(x.id) && x.id !== user.id); const went = old.find((x) => !now.has(x.id) && x.id !== user.id);
            if (came || went) setPresenceCue({ text: came ? `${came.name} joined` : `${went.name} left`, key: Date.now() });
          }
          return p.people;
        });
      },
      // Phase J: my message was posted but the room's rules meant no AI reply.
      'room:skipped': (p) => { if (mine(p) && SKIPPED_TEXT[p.why]) setNotice(SKIPPED_TEXT[p.why]); },
      connect: () => { if (current.current) ask('chat:join', { chatId: current.current }); },
    };
    for (const [event, handler] of Object.entries(handlers)) s.on(event, handler);
    return () => { for (const [event, handler] of Object.entries(handlers)) s.off(event, handler); };
  }, [load, onReplyDone, readAloud]);

  useEffect(() => { if (!window.location.hash) bottom.current?.scrollIntoView({ block: 'end' }); }, [messages]);

  const act = useCallback(async (event, payload) => {
    const ack = await ask(event, { chatId: current.current, ...payload });
    if (!ack.ok) setError(ack.error.message);
  }, []);

  // Esc stops the reply being written (unless a dialog is open; Esc closes that instead).
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape' && replyingId && !document.querySelector('[role=dialog]')) act('reply:stop');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [replyingId, act]);

  async function ensureChat() {
    if (current.current) return current.current;
    const r = await api('/api/chats', { method: 'POST', body: { category: newCategory, ...(temporaryNew && { temporary: true }), ...(pendingMode && { mode: pendingMode }) } });
    setPendingMode(null);
    const id = r.chat.id;
    // Keep the draft that is about to be sent from being saved under the new chat.
    try { localStorage.removeItem(draftKey(null)); } catch { /* private mode */ }
    createdHere.current = id;
    current.current = id;
    setChat(r.chat);
    setMessages([]);
    setPins([]);
    onChatCreated(r.chat);
    await ask('chat:join', { chatId: id });
    return id;
  }

  // Phase Z1: the quick actions people pick for their new-chat screen.
  const LINKS = { learn: '/learn', saved: '/saved', brain: '/brain', time: '/time', life: '/life', india: '/india' };
  function runQuickAction(a) {
    if (LINKS[a]) { window.location.assign(LINKS[a]); return; }
    if (a === 'new-temporary') { onNewTemporary?.(); return; }
    if (a === 'web-search') { setWebSearch(true); document.getElementById('composer-input')?.focus(); return; }
    const sel = { 'upload-file': '[aria-label="Choose a file to chat with"]', voice: '[aria-label="Speak your message"], [aria-label="Hold to talk"]' }[a];
    document.querySelector(sel)?.click();
  }

  async function send(content, files = attachments, extra = {}) {
    setError('');
    playSound('send');
    // Phase Q: a new chat's first question that is very close to an earlier one shows the old
    // answer first (one embedding request; skipped with "Ask again anyway").
    if (!current.current && !temporaryNew && !side && !extra.skipCheck && !files.length && !extra.imageIds?.length
      && content.trim().length >= 8 && user.settings?.brain?.askedBefore !== false && feature('asked_before')) {
      const match = await askedBefore(content);
      if (match) { setAskedMatch({ match, content, files, extra }); setDraft(content); return false; }
    }
    setAskedMatch(null);
    const pendingId = `pending-${Date.now()}`;
    setPendingSends((l) => [...l, { id: pendingId, role: 'user', content, pending: true, images: [], attachments: files.map(({ name, text }) => ({ name, text })) }]);
    const settle = () => setPendingSends((l) => l.filter((p) => p.id !== pendingId));
    try {
      const id = await ensureChat();
      const ack = await ask('message:send', {
        chatId: id,
        content,
        ...(files.length && { attachments: files.map(({ name, text }) => ({ name, text })) }),
        ...(extra.imageIds?.length && { imageIds: extra.imageIds }),
        ...(extra.webSearch && { webSearch: true }),
        ...(anonymous && chat?.room?.settings?.allowAnonymous && { anonymous: true }),
      });
      settle();
      if (!ack.ok) {
        setError(ack.error.message);
        setDraft(content);
        if (['daily_limit_reached', 'ai_quota_exhausted'].includes(ack.error.code) && feature('send_at_reset')) setQueueOffer({ chatId: id, content, code: ack.error.code });
        return false;
      }
      setAttachments([]);
      if (extra.imageIds?.length) setImages([]);
      if (extra.webSearch) setWebSearch(false);
      // Asked to be reminded later: Lumen works out the time and offers to book it (nothing is booked without a click).
      if (REMIND.test(content) && feature('future_messages')) {
        api('/api/time/reminders/parse', { method: 'POST', body: { text: content.slice(0, 500) } })
          .then((r) => { if (r.when && current.current === id) setReminderOffer({ ...r, chatId: id }); }).catch(() => {});
      }
      return true;
    } catch (err) {
      settle();
      setError(err.message);
      setDraft(content);
      return false;
    }
  }
  sendRef.current = send;

  async function rate(m, rating) {
    setMessages((l) => l.map((x) => (x.id === m.id ? { ...x, myRating: rating } : x)));
    const path = `/api/chats/${current.current}/messages/${m.id}/feedback`;
    try { await (rating ? api(path, { method: 'PUT', body: { rating } }) : api(path, { method: 'DELETE' })); } catch (err) { setError(err.message); }
  }

  async function branch(m, index) {
    try {
      const view = await api(`/api/chats/${current.current}/branch`, { method: 'POST', body: { messageId: m.id, index } });
      setMessages(view.messages);
    } catch (err) { setError(err.message); }
  }

  const run = (fn) => async (...args) => { setError(''); try { await fn(...args); } catch (err) { setError(err.message); } };
  const react = run(async (m, emoji) => {
    const r = await api(`/api/chats/${current.current}/messages/${m.id}/reactions`, { method: 'POST', body: { emoji } });
    setMessages((l) => l.map((x) => (x.id === m.id ? { ...x, reactions: r.reactions, myReactions: r.myReactions } : x)));
  });
  const bookmark = run(async (m) => {
    if (m.bookmarked) await api(`/api/bookmarks/by-message/${m.id}`, { method: 'DELETE' });
    else await api('/api/bookmarks', { method: 'POST', body: { chatId: current.current, messageId: m.id } });
    setMessages((l) => l.map((x) => (x.id === m.id ? { ...x, bookmarked: !m.bookmarked } : x)));
    setNotice(m.bookmarked ? 'Removed from Saved.' : 'Saved. Find it on the Saved page.');
  });
  const pinned = new Set(pins.map((p) => p.id));
  const pin = run(async (m) => {
    const r = await api(`/api/chats/${current.current}/pins/${m.id}`, { method: pinned.has(m.id) ? 'DELETE' : 'PUT' });
    setPins(r.pins);
  });
  const fork = run(async (m) => {
    const r = await api(`/api/chats/${current.current}/messages/${m.id}/fork`, { method: 'POST' });
    onForked?.(r.chat);
  });
  const openThread = run(async (m) => {
    const r = await api(`/api/chats/${current.current}/messages/${m.id}/thread`, { method: 'POST' });
    onOpenChat?.(r.chat.id);
  });
  const merge = run(async () => {
    setNotice('Summarising the thread…');
    const r = await api(`/api/chats/${current.current}/merge`, { method: 'POST' });
    onOpenChat?.(r.chatId, r.messageId);
  });
  const openCanvas = run(async (m) => {
    const r = await api(`/api/chats/${current.current}/canvases`, { method: 'POST', body: { messageId: m.id } });
    setNavOpen(false);
    setCanvasId(r.canvas.id);
  });
  const deleteTemporary = async () => {
    await api(`/api/chats/${current.current}`, { method: 'DELETE' });
    onDeleted?.(current.current);
  };

  // Highlight-to-ask: select words in a reply, then ask about just that part.
  function onMouseUp() {
    const sel = window.getSelection();
    const text = sel?.toString().trim();
    if (!text || text.length < 3 || !sel.rangeCount) { setSelAsk(null); return; }
    const node = sel.anchorNode?.nodeType === 1 ? sel.anchorNode : sel.anchorNode?.parentElement;
    if (!node?.closest('[data-reply]')) { setSelAsk(null); return; }
    const rect = sel.getRangeAt(0).getBoundingClientRect();
    setSelAsk({ text: text.slice(0, 1500), x: rect.left + rect.width / 2, y: rect.top });
  }
  // Phase H: a word or short phrase picked in a reply goes into the vocabulary builder.
  async function addSelectionToVocab() {
    const word = selAsk.text.replace(/[.,;:!?"'()“”‘’]+$/g, '').trim();
    const sel = window.getSelection();
    const block = (sel?.anchorNode?.nodeType === 1 ? sel.anchorNode : sel?.anchorNode?.parentElement)?.closest('p, li, td, blockquote');
    const context = block?.textContent?.trim().slice(0, 300) ?? '';
    setSelAsk(null);
    sel?.removeAllRanges();
    setNotice(`Looking up "${word}"…`);
    try {
      const r = await api('/api/learn/vocab', { method: 'POST', body: { word, ...(context && { context }) } });
      setNotice(`Added "${r.word.word}" to your vocabulary: ${r.word.meaning}`);
    } catch (err) { setNotice(''); setError(err.message); }
  }
  function askAboutSelection() {
    const quoted = selAsk.text.split('\n').map((l) => `> ${l}`).join('\n');
    setDraft(`${quoted}\n\n`);
    setSelAsk(null);
    window.getSelection()?.removeAllRanges();
    requestAnimationFrame(() => { const el = document.getElementById('composer-input'); el?.focus(); el?.setSelectionRange(el.value.length, el.value.length); });
  }

  // Drag and drop anywhere: PDFs go to the chat's documents, text files become attachments.
  async function onDrop(e) {
    e.preventDefault();
    setDragging(false);
    const files = [...(e.dataTransfer?.files ?? [])];
    if (!files.length) return;
    setError('');
    const added = [];
    for (const file of files) {
      if (isImageFile(file)) {
        if (!feature('images')) { setError('Sending images is switched off right now.'); continue; }
        if (images.length >= 4) { setError('At most 4 images per message.'); continue; }
        const key = `${file.name}-${Math.random().toString(36).slice(2)}`;
        setImages((cur) => [...cur, { key, name: file.name, uploading: true, preview: URL.createObjectURL(file) }]);
        uploadImage(file)
          .then((up) => setImages((cur) => cur.map((i) => (i.key === key ? { ...i, ...up, uploading: false } : i))))
          .catch((err) => { setImages((cur) => cur.filter((i) => i.key !== key)); setError(err.message); });
        continue;
      }
      if (file.type === 'application/pdf' || /\.(pdf|docx)$/i.test(file.name)) {
        if (!feature('documents')) { setError('PDF chat is switched off right now.'); continue; }
        if (chat && !chat.isOwner) { setError('Only the chat owner can add PDFs.'); continue; }
        if (chat?.temporary || (!chat && temporaryNew)) { setError('PDFs can\'t be added to temporary chats.'); continue; }
        try {
          const id = await ensureChat();
          // DocumentsBar is mounted for this chat once it exists; let it render first.
          setTimeout(() => window.dispatchEvent(new CustomEvent('lumen:upload-pdf', { detail: { chatId: id, file } })), 50);
        } catch (err) { setError(err.message); }
      } else if (file.type.startsWith('text/') || TEXT_FILE.test(file.name)) {
        if (file.size > 200_000) { setError(`${file.name} is too big to attach (60,000 characters at most).`); continue; }
        const text = (await file.text()).slice(0, 60_000);
        if (text.trim()) added.push({ name: file.name, text });
      } else {
        setError(`${file.name}: Lumen can read PDF, Word (.docx), text and CSV files and images. Old .doc files: save as .docx first.`);
      }
    }
    if (added.length) setAttachments((list) => [...list, ...added].slice(0, 3));
  }

  useEffect(() => {
    if (chatId || !feature('smart_starters')) return;
    api('/api/me/starters').then((r) => setStarters(r.starters)).catch(() => {});
  }, [chatId]); // eslint-disable-line react-hooks/exhaustive-deps
  // A pending copy disappears as soon as the real message (same text, from me) is in the list.
  const shownPending = pendingSends.filter((p) => !messages.some((m) => m.role === 'user' && m.content === p.content && (!m.author || m.author.id === user.id) && !m.pending));
  const empty = !chatId && messages.length === 0 && shownPending.length === 0;
  const tint = chat?.persona ? colorFor(chat.persona.name) : null;
  const categories = options?.categories ?? [];
  const questions = messages.filter((m) => m.role === 'user');
  async function setCategory(category) {
    if (!chat) { setNewCategory(category); return; }
    try { const c = await onPatchChat(chat.id, { category }); setChat((old) => ({ ...old, category: c.category })); } catch (err) { setError(err.message); }
  }
  const isTemp = chat?.temporary || (!chat && temporaryNew);
  const canShare = chat && chat.isOwner && !chat.temporary && !(chat.room?.enabled && chat.room.memberCount > 0) && feature('share_links');
  return (
    <main className={`relative flex min-w-0 flex-1 flex-col bg-bg ${side ? 'border-l border-line' : ''}`} aria-label={side ? 'Side-by-side chat' : undefined}
      onDragOver={(e) => { if (e.dataTransfer?.types?.includes('Files')) { e.preventDefault(); setDragging(true); } }}
      onDragLeave={(e) => { if (e.currentTarget === e.target) setDragging(false); }}
      onDrop={onDrop}>
      {!side && <><AccountBanners /><ConsentGate /></>}
      <header className="relative z-10 flex flex-wrap items-center gap-x-1 gap-y-1.5 border-b border-line bg-bg/85 px-2 py-2 backdrop-blur-glass sm:px-3">
        {tint && <span aria-hidden className="pointer-events-none absolute inset-x-0 -bottom-px h-px" style={{ background: `linear-gradient(90deg, transparent, ${tint}, transparent)` }} />}
        <IconButton label="Open menu" className={cn(!sidebarCollapsed && 'md:hidden')} onClick={onOpenMenu}><PanelLeft className="h-[18px] w-[18px]" /></IconButton>
        <h1 className="flex min-w-[6rem] flex-1 items-center gap-1.5 truncate px-1 text-[0.95rem] font-semibold tracking-[-0.01em] text-ink">
          {isTemp && <Ghost aria-label="Temporary" className="h-4 w-4 shrink-0 text-ink-3" />}
          <span className="truncate">{chat?.title ?? (temporaryNew ? 'Temporary chat' : 'New chat')}</span>
        </h1>
        <span className="hidden xl:inline-flex"><SeasonBanner settings={user.settings} /></span>
        <div className="scrollbar-none order-last -mx-2 flex w-[calc(100%+1rem)] items-center gap-1 overflow-x-auto px-2 lg:order-none lg:mx-0 lg:w-auto lg:px-0">
          {categories.length > 0 && (!chat || chat.isOwner) && !chat?.threadOf && (
            <select aria-label="Category" title="Category" value={chat?.category ?? newCategory} onChange={(e) => setCategory(e.target.value)} className="h-8 shrink-0 cursor-pointer rounded-full border border-line bg-surface-2 px-3 text-xs text-ink-2 transition duration-fast hover:border-line-strong hover:text-ink max-w-[11rem]">
              {categories.map((c) => <option key={c} value={c}>{categoryLabel(c)}</option>)}
            </select>
          )}
          {chat?.isOwner ? (
            <span className="relative inline-flex shrink-0 items-center">
              {tint && <span aria-hidden className="pointer-events-none absolute left-2.5 h-2 w-2 rounded-full" style={{ background: tint }} />}
              <select aria-label="Persona for this chat" value={chat.persona?.id ?? ''}
                onChange={async (e) => { try { const c = await onPatchChat(chat.id, { personaId: e.target.value || null }); setChat((old) => ({ ...old, persona: c.persona })); } catch (err) { setError(err.message); } }}
                className={cn('h-8 shrink-0 cursor-pointer rounded-full border border-line bg-surface-2 px-3 text-xs text-ink-2 transition duration-fast hover:border-line-strong hover:text-ink max-w-[12rem]', tint && 'pl-6')}>
                <option value="">No persona</option>
                {personas.map((p) => <option key={p.id} value={p.id}>{p.emoji} {p.name}</option>)}
              </select>
            </span>
          ) : chat?.persona && <span className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-line px-3 text-xs text-ink-2"><span aria-hidden className="h-2 w-2 rounded-full" style={{ background: tint }} />{chat.persona.emoji} {chat.persona.name}</span>}
          {questions.length >= 3 && <IconButton label="Questions in this chat" aria-expanded={navOpen} onClick={() => setNavOpen((o) => !o)} className={cn('shrink-0', navOpen && 'bg-ink/[0.06] text-ink')}><ListOrdered className="h-[18px] w-[18px]" /></IconButton>}
          {feature('voice') && feature('hands_free') && canListen() && canSpeak() && (
            <IconButton label={handsFree ? 'Stop hands-free conversation' : 'Hands-free conversation'} aria-pressed={Boolean(handsFree)} onClick={() => (handsFree ? endHandsFree() : startHandsFree())}
              className={cn('shrink-0', handsFree && 'bg-lumen-500/10 text-lumen-700 dark:text-lumen-300')}><Headphones className="h-[18px] w-[18px]" /></IconButton>
          )}
          {feature('chat_modes') && (!chat || chat.isOwner) && !chat?.threadOf && (
            <IconButton label="Chat mode" onClick={() => setModeOpen(true)} className="shrink-0"><SlidersHorizontal className="h-[18px] w-[18px]" /></IconButton>
          )}
          {chat?.isOwner && feature('devils_advocate') && (
            <IconButton label="Devil's advocate" aria-pressed={Boolean(chat.devilsAdvocate)} className={cn('shrink-0', chat.devilsAdvocate && 'bg-danger/10 text-danger')}
              onClick={async () => { try { const c = await onPatchChat(chat.id, { devilsAdvocate: !chat.devilsAdvocate }); setChat((old) => ({ ...old, devilsAdvocate: c.devilsAdvocate })); } catch (err) { setError(err.message); } }}><Drama className="h-[18px] w-[18px]" /></IconButton>
          )}
          {feature('persona_duel') && <IconButton label="Persona duel" onClick={() => setDuelOpen(true)} className="shrink-0"><Swords className="h-[18px] w-[18px]" /></IconButton>}
        </div>
        {chat && feature('rooms') && !chat.temporary && !chat.threadOf && (chat.isOwner || chat.room?.enabled) && (
          <Button variant="ghost" size="sm" className="h-9 shrink-0 gap-1.5 px-2" onClick={() => setRoomOpen(true)} aria-label="Group room"
            title={present.length > 1 ? `Here now: ${present.map((p) => p.name).join(', ')}` : 'Group room'}>
            {present.length > 1 ? (
              <span className="flex items-center">
                <span className="flex -space-x-2">
                  {present.slice(0, 3).map((p) => <span key={p.id} className="animate-fade-up rounded-full ring-2 ring-bg"><Avatar name={p.name} size={24} /></span>)}
                </span>
                <span className="tabular ml-1.5 inline-flex items-center gap-1 text-xs text-success"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-success" />{present.length} here</span>
              </span>
            ) : <Users aria-hidden className="h-[18px] w-[18px]" />}
          </Button>
        )}
        {presenceCue && <span key={presenceCue.key} role="status" className="hidden shrink-0 animate-fade-up rounded-full bg-success/10 px-2.5 py-1 text-xs font-medium text-success sm:inline">{presenceCue.text}</span>}
        {chat && <ChatMenu chat={chat} messages={messages} botName={botName} userName={user.name} canShare={canShare} onDeleteTemporary={deleteTemporary} onError={setError} />}
        {side && <IconButton label="Close side-by-side" onClick={onCloseSide}><X className="h-[18px] w-[18px]" /></IconButton>}
      </header>
      {chat?.threadOf && (
        <div className="flex flex-wrap items-center gap-2 border-b border-line bg-surface-1 px-4 py-2 text-sm">
          <span className="min-w-0 flex-1 truncate text-ink-2">Side thread about: <em className="text-ink">“{chat.threadOf.quote.replace(/\s+/g, ' ').slice(0, 120)}…”</em></span>
          <Button variant="ghost" size="xs" onClick={() => onOpenChat?.(chat.threadOf.chatId, chat.threadOf.messageId)}><ArrowLeft aria-hidden className="h-3.5 w-3.5" /><span className="sr-only">↩ </span>Back to the main chat</Button>
          <Button variant="secondary" size="xs" disabled={Boolean(replyingId) || !messages.some((m) => m.role === 'assistant')} onClick={merge}>Merge summary into main chat</Button>
        </div>
      )}
      {isTemp && (
        <div role="note" className="flex items-center justify-center gap-1.5 border-b border-line bg-surface-1 px-4 py-1.5 text-center text-xs text-ink-2">
          <Ghost aria-hidden className="h-3.5 w-3.5 shrink-0" />Temporary chat: not in your chat list or search, no memories used or saved, deleted automatically after 24 hours.
        </div>
      )}
      {pins.length > 0 && (
        <div className="border-b border-line bg-bg px-4 py-1.5 text-sm">
          <button type="button" onClick={() => setPinsOpen((o) => !o)} aria-expanded={pinsOpen} className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-2 hover:text-ink"><Pin aria-hidden className="h-3.5 w-3.5 text-lumen-600 dark:text-lumen-400" /><span className="sr-only">📌 </span>{pins.length} pinned {pinsOpen ? '▴' : '▾'}</button>
          {pinsOpen && (
            <ul className="mt-1 space-y-1">
              {pins.map((p) => (
                <li key={p.id}><button type="button" onClick={() => { if (!scrollToMessage(p.id)) setNotice('That pinned message is on another version of this chat.'); }}
                  className="w-full truncate rounded-md px-2 py-1 text-left text-xs text-ink-2 hover:bg-ink/[0.05] hover:text-ink">{p.role === 'user' ? 'You' : botName}: {p.excerpt}</button></li>
              ))}
            </ul>
          )}
        </div>
      )}
      {chat && roomOpen && <RoomDialog chatId={chat.id} open={roomOpen} onClose={() => setRoomOpen(false)}
        onRoomChanged={(settings) => setChat((old) => ({ ...old, room: { ...old.room, settings: { ...old.room?.settings, ...settings } } }))} />}
      {billOpen && chat && <BillDialog chatId={chat.id} people={roomPeople.length ? roomPeople : [user.name]} me={user.name} onClose={() => setBillOpen(false)} onPosted={() => setNotice('Bill split posted.')} />}
      <ModeStrip chat={chat} pendingMode={pendingMode} canEdit={!chat || chat.isOwner} onChange={() => setModeOpen(true)}
        onScored={(modeResult) => setChat((old) => ({ ...old, modeResult }))} />
      <ModeDialog open={modeOpen} current={chat ? chat.mode : pendingMode} onClose={() => setModeOpen(false)}
        onSave={async (mode) => {
          if (!chat) { setPendingMode(mode); return; }
          const c = await onPatchChat(chat.id, { mode });
          setChat((old) => ({ ...old, mode: c.mode, modeResult: c.modeResult }));
        }} />
      <DuelDialog open={duelOpen} onClose={() => setDuelOpen(false)} personas={personas} botName={botName} />
      <div className="flex min-h-0 flex-1">
        <div aria-live="polite" aria-label="Reply announcements" className="sr-only">{announcement}</div>
        <div className={`flex-1 overflow-y-auto ${wallpaper !== 'custom' && wallpaper !== 'none' ? `wallpaper-${wallpaper}` : ''}`} data-wallpaper={wallpaper}
          style={wallpaper === 'custom' && media.wallpaperUrl ? { backgroundImage: `linear-gradient(rgb(255 255 255 / 0.82), rgb(255 255 255 / 0.82)), url(${imageUrl(media.wallpaperUrl)})`, backgroundSize: 'cover', backgroundPosition: 'center' } : undefined}
          onMouseUp={onMouseUp} onScroll={() => selAsk && setSelAsk(null)}>
          {empty ? (
            <div className="festive-pattern mx-auto flex min-h-full max-w-2xl flex-col items-center justify-center px-4 py-10 text-center">
              <Orb state="idle" size={56} className="mb-6" label={botName} />
              <h2 className="max-w-xl text-[1.75rem] font-semibold leading-tight tracking-[-0.025em] text-ink sm:text-display-sm">{temporaryNew ? 'A temporary chat. Nothing here is kept.' : (user.settings?.greeting || `Hi ${user.name.split(' ')[0]}, what can I help with?`)}</h2>
              {!temporaryNew && <Onboarding />}
              <div aria-label="Suggestions" className="mt-8 grid w-full gap-2 sm:grid-cols-2">
                {(startersFor(user.settings) ?? (user.settings?.home?.chips?.length ? user.settings.home.chips.map((text) => ({ kind: 'prompt', text })) : null) ?? starters ?? STARTERS.map((text) => ({ kind: 'prompt', text }))).map((s, i) => (
                  <button key={s.text} type="button" onPointerMove={spot} style={{ animationDelay: `${i * 50}ms` }}
                    onClick={() => (s.kind === 'open' ? onOpenChat?.(s.chatId) : s.kind === 'link' ? window.location.assign(s.url) : send(s.text, []))}
                    className={cn('spotlight animate-fade-up rounded-xl border p-3.5 text-left text-sm leading-snug text-ink transition duration-base ease-out hover:-translate-y-px hover:border-line-strong hover:shadow-md active:scale-[0.99]', s.kind === 'prompt' ? 'border-line bg-surface-2' : 'border-lumen-500/30 bg-lumen-500/[0.06]')}>
                    {s.label && <span className="mr-1.5 font-mono text-xs text-ink-3">{s.label}</span>}{s.kind === 'open' && <CornerUpLeft aria-hidden className="mr-1.5 inline h-3.5 w-3.5 -translate-y-px text-lumen-600 dark:text-lumen-400" />}{s.kind === 'open' ? s.text.replace(/^↩\s*/, '') : s.text}
                  </button>
                ))}
              </div>
              {(user.settings?.home?.actions ?? []).length > 0 && !temporaryNew ? (
                <div aria-label="Quick actions" className="mt-6 flex flex-wrap justify-center gap-2">
                  {user.settings.home.actions.map((a) => (
                    <Button key={a} variant="secondary" size="sm" onClick={() => runQuickAction(a)}>{QUICK_ACTIONS[a]}</Button>
                  ))}
                </div>
              ) : (
              <p className="mt-6 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-xs text-ink-3">
                <span className="inline-flex items-center gap-1"><ImagePlus aria-hidden className="h-3.5 w-3.5" />Add a photo</span>
                <span className="inline-flex items-center gap-1"><Globe aria-hidden className="h-3.5 w-3.5" />Search the web</span>
                <span className="inline-flex items-center gap-1"><FileUp aria-hidden className="h-3.5 w-3.5" />Drop a PDF or Word file</span>
                <span>Type <kbd className="rounded border border-line bg-surface-1 px-1 font-mono">/</kbd> for saved prompts</span>
              </p>
              )}
            </div>
          ) : (
            <div className="msg-list mx-auto max-w-3xl space-y-7 px-4 py-6 sm:px-6 sm:py-8">
              {inRoom && <RoomHeader room={roomInfo} />}
              {loading && messages.length === 0 && (
                <div className="space-y-6" aria-label="Loading messages" role="status">
                  <div className="ml-auto h-10 w-2/5 rounded-2xl skeleton" />
                  <div className="space-y-2"><div className="h-4 w-11/12 skeleton" /><div className="h-4 w-4/5 skeleton" /><div className="h-4 w-2/3 skeleton" /></div>
                </div>
              )}
              {messages.map((m, i) => (
                <Message key={m.id} message={m} botName={botName} isLast={i === messages.length - 1} question={messages[i - 1]?.role === 'user' ? messages[i - 1].content : ''} streaming={m.id === replyingId || m.status === 'streaming'} busy={Boolean(replyingId)}
                  onRegenerate={(x) => act('message:regenerate', { messageId: x.id })} onRate={rate} onSuggestion={(s) => send(s, [])} onBranch={branch}
                  canEdit={m.role === 'user' && m.author?.id === user.id} onEdit={(x, content) => act('message:edit', { messageId: x.id, content })} onSpeak={readAloud}
                  chatId={chat?.id} languages={options?.languages ?? []} defaultLanguage={user.settings?.language} inRoom={inRoom} roomLang={roomLang}
                  onCommentSaved={(x, comment) => setMessages((l) => l.map((y) => (y.id === x.id ? { ...y, myRating: 'down', myComment: comment } : y)))}
                  isHost={Boolean(chat?.isOwner)} onRemove={async (x) => { if (!window.confirm('Remove this message for everyone in the room?')) return; try { await api(`/api/chats/${chat.id}/room/messages/${x.id}`, { method: 'DELETE' }); setMessages((l) => l.map((y) => (y.id === x.id ? { ...y, removed: true, content: '' } : y))); } catch (err) { setError(err.message); } }}
                  onRewrite={(x, opts) => act('message:regenerate', { messageId: x.id, ...opts })} onReact={react} onBookmark={bookmark}
                  onPin={pin} pinned={pinned.has(m.id)} onFork={chat?.temporary ? null : fork} onThread={openThread} onOpenChat={onOpenChat}
                  streamSpeed={speed} inThread={Boolean(chat?.threadOf)} onCanvas={chat ? openCanvas : null} />
              ))}
              {shownPending.map((p) => (
                <div key={p.id} className="animate-fade-up opacity-70" aria-label="Sending">
                  <Message message={p} botName={botName} streaming={false} isLast={false} busy chatId={chat?.id} onRegenerate={() => {}} onRate={() => {}} onSuggestion={() => {}} onBranch={() => {}} />
                </div>
              ))}
              <div ref={bottom} />
            </div>
          )}
        </div>
        {canvasId && chat && (
          <CanvasPanel chatId={chat.id} canvasId={canvasId} onSwitch={setCanvasId} onClose={() => setCanvasId(null)}
            onInsert={(text) => { setDraft(text); requestAnimationFrame(() => document.getElementById('composer-input')?.focus()); }} />
        )}
        {todosOpen && inRoom && !canvasId && <TodosPanel chatId={chat.id} onClose={() => setTodosOpen(false)} />}
        {gamesOpen && inRoom && !canvasId && <GamesPanel chatId={chat.id} me={user.id} isOwner={Boolean(chat.isOwner)} onClose={() => setGamesOpen(false)} />}
        {navOpen && !canvasId && (
          <nav aria-label="Questions in this chat" className="w-64 shrink-0 animate-fade-in overflow-y-auto border-l border-line bg-surface-1 p-3 text-sm">
            <div className="mb-2 flex items-center justify-between"><span className="font-medium text-ink">Questions</span>
              <IconButton label="Close questions" size="icon-sm" tooltip={false} onClick={() => setNavOpen(false)}><X className="h-4 w-4" /></IconButton></div>
            <ol className="list-decimal space-y-1.5 pl-5 marker:text-ink-3">
              {questions.map((q) => (
                <li key={q.id}><button type="button" onClick={() => scrollToMessage(q.id)} className="line-clamp-2 text-left text-ink-2 hover:text-ink">{q.content}</button></li>
              ))}
            </ol>
          </nav>
        )}
      </div>
      {selAsk && (
        <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={askAboutSelection}
          style={{ left: selAsk.x, top: Math.max(8, selAsk.y - 40) }}
          className="fixed z-40 inline-flex -translate-x-1/2 animate-fade-in items-center gap-1.5 rounded-full bg-stone-900 px-3 py-1.5 text-xs font-medium text-stone-50 shadow-lg dark:bg-stone-100 dark:text-stone-900"><MessageCircleQuestion aria-hidden className="h-3.5 w-3.5" />Ask about this</button>
      )}
      {selAsk && feature('learning') && selAsk.text.split(/\s+/).length <= 3 && selAsk.text.length <= 60 && (
        <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={addSelectionToVocab}
          style={{ left: selAsk.x, top: Math.max(8, selAsk.y - 40) + 34 }}
          className="fixed z-40 inline-flex -translate-x-1/2 animate-fade-in items-center gap-1.5 rounded-full bg-lumen-500 px-3 py-1.5 text-xs font-medium text-stone-950 shadow-lg"><BookA aria-hidden className="h-3.5 w-3.5" />Add to vocabulary</button>
      )}
      {dragging && (
        <div className="pointer-events-none absolute inset-2 z-30 grid animate-fade-in place-items-center rounded-2xl border-2 border-dashed border-lumen-500/70 bg-bg/85 text-lg font-medium text-ink backdrop-blur-[2px]">
          Drop images, PDFs, Word or text files
        </div>
      )}
      {(error || notice) && <p role={error ? 'alert' : 'status'} className={`mx-auto mb-1 w-full max-w-3xl px-4 text-sm sm:px-6 ${error ? 'text-danger' : 'text-ink-2'}`}>{error || notice}</p>}
      {queueOffer && queueOffer.chatId === chat?.id && (
        <QueueOffer chatId={queueOffer.chatId} content={queueOffer.content} code={queueOffer.code}
          onDone={(msg) => { setQueueOffer(null); if (msg) { setNotice(msg); setError(''); setDraft(''); setQueuedKey((k) => k + 1); } }} />
      )}
      {chat?.id && feature('send_at_reset') && <QueuedChip chatId={chat.id} refreshKey={queuedKey} />}
      {askedMatch && !chat && (
        <AskedBeforeCard match={askedMatch.match}
          onOpen={() => { const m = askedMatch.match; setAskedMatch(null); setDraft(''); onOpenChat?.(m.chatId, m.messageId); }}
          onAskAnyway={() => { const a = askedMatch; setAskedMatch(null); setDraft(''); send(a.content, a.files, { ...a.extra, skipCheck: true }); }}
          onClose={() => setAskedMatch(null)} />
      )}
      {chat?.id && !chat.temporary && !chat.threadOf && messages.length >= 2 && !replyingId && feature('related_chats') && (
        <RelatedChats chatId={chat.id} refreshKey={Math.floor(messages.length / 6)} onOpen={(id) => onOpenChat?.(id)} />
      )}
      {reminderOffer && reminderOffer.chatId === chat?.id && (
        <ReminderOffer offer={reminderOffer} chatId={reminderOffer.chatId} onDone={(msg) => { setReminderOffer(null); if (msg) setNotice(msg); }} />
      )}
      {handsFree && (
        <div role="status" aria-label="Hands-free status" className="mx-auto mb-1 flex w-full max-w-3xl items-center gap-3 rounded-xl border border-lumen-500/25 bg-lumen-500/[0.07] px-4 py-2 text-sm text-ink">
          <Orb state={handsFree} size={22} label="" />
          <span>{{ listening: 'Listening… speak now', thinking: `${botName} is thinking…`, speaking: 'Speaking… it will listen again after' }[handsFree]}</span>
          <span className="text-xs opacity-70">({listenLang})</span>
          <Button size="xs" variant="ghost" onClick={() => setVoiceFull(true)} className="ml-auto gap-1"><Maximize2 aria-hidden className="h-3.5 w-3.5" />Full screen</Button>
          <Button size="xs" variant="secondary" onClick={() => endHandsFree()}>Stop</Button>
        </div>
      )}
      {handsFree && voiceFull && <VoiceOverlay state={handsFree} botName={botName} onStop={() => { setVoiceFull(false); endHandsFree(); }} onMinimise={() => setVoiceFull(false)} />}
      {feature('documents') && !chat?.temporary && <DocumentsBar chatId={chat?.id} isOwner={Boolean(chat?.isOwner)} />}
      <ModeBanner user={user} handsFree={Boolean(handsFree)} onSpeak={startHandsFree} onStopSpeak={() => endHandsFree()} />
      {inRoom && (
        <RoomBar chat={chat} me={user.name} people={roomPeople} anonymous={anonymous} setAnonymous={setAnonymous} roomLang={roomLang} setRoomLang={setRoomLang}
          languages={options?.languages ?? []} onTodos={() => setTodosOpen((o) => !o)} onGames={() => setGamesOpen((o) => !o)} onBill={() => setBillOpen(true)} onNotice={setNotice} onError={setError} />
      )}
      <Composer onSend={send} onStop={() => act('reply:stop')} replying={Boolean(replyingId)} draft={draft} setDraft={setDraft}
        attachments={attachments} setAttachments={setAttachments} lang={listenLang} placeholder={tr('composer.placeholder').replace('Lumen', botName)}
        images={images} setImages={setImages} webSearch={webSearch} setWebSearch={setWebSearch} />
    </main>
  );
}
