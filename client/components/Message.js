'use client';
import { numLocale } from '@/lib/format';
import { useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import {
  AlertCircle, Bookmark, CalendarPlus, Check, ChevronLeft, ChevronRight, Copy, EyeOff, FileText, Flag, GitBranch,
  GitCompare, Globe, HelpCircle, Languages, Mail, MessageSquareText, MessagesSquare, PanelRight, Pencil, Pin, RefreshCw,
  ShieldCheck, Sparkles, ThumbsDown, ThumbsUp, Type, Users, Volume2, ImageIcon, Trash2 } from 'lucide-react';
import { CalendarPanel, FeedbackPanel, GmailPanel, TranslatePanel } from './ReplyPanels';
import { FactBadge, ParentsPanel, ScriptPanel, WhyPanel, markPhrases } from './TrustPanels';
import { RoomTranslated } from './RoomTools';
import { BotAvatar } from './AppearancePanels';
import { RichMarkdown } from './Rich';
import Orb from './Orb';
import { Avatar, Button, IconButton, Textarea, Tooltip, cn } from './ui';
import {
  Attachments, MoreMenu, ReactionBar, RewritePanel, ThreadSummary, VARIANT_LABELS, VersionDiff, readStats, useSmoothText,
} from './MessageTools';
import { useAuth } from '@/lib/auth';
import { api, trackEvent } from '@/lib/api';
import { useSite } from '@/lib/site';
import { Markdown } from '@/lib/markdown';
import { imageUrl } from '@/lib/images';
import { useLowData } from '@/lib/lowData';

const ReportPanel = dynamic(() => import('./SecurityPanels').then((m) => m.ReportPanel), { ssr: false });

// Message actions stay out of the way: on devices with a mouse they appear when you hover or focus a
// message (and always on the latest reply); on touch screens they are always there.
const ACTIONS = 'flex flex-wrap items-center gap-0.5 transition-opacity duration-base [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover/msg:opacity-100 [@media(hover:hover)]:focus-within:opacity-100 has-[[data-state=open]]:!opacity-100';
const I = 'h-4 w-4';

// A small icon action under a message. Same names as before, so screen readers and tests find them.
const Act = ({ label, active, children, ...props }) => (
  <IconButton label={label} size="icon-sm" className={cn('h-7 w-7', active && 'bg-lumen-500/10 text-lumen-700 dark:text-lumen-300')} {...props}>{children}</IconButton>
);

// A picture sent in the chat. In low-data mode it loads only when tapped.
function ChatImage({ image: i }) {
  const lowData = useLowData();
  const [show, setShow] = useState(false);
  if (lowData && !show) {
    return (
      <button type="button" onClick={() => setShow(true)} aria-label={`Load picture ${i.name}`}
        className="inline-flex items-center gap-1.5 rounded-xl border border-dashed border-line-strong px-3 py-6 text-xs text-ink-3 hover:text-ink"><ImageIcon aria-hidden className="h-4 w-4" />Tap to load picture</button>
    );
  }
  return (
    <a href={imageUrl(i.url)} target="_blank" rel="noopener noreferrer" title={i.name}>
      <img src={imageUrl(i.url)} alt={i.name} loading="lazy" className="max-h-48 max-w-[14rem] rounded-xl border border-line object-cover" />
    </a>
  );
}

// Where a reply's facts came from (web pages read, search results, Wikipedia), plus Google's
// search suggestions when the answer was grounded in Google Search (shown as Google requires).
function Sources({ m }) {
  if (!m.sources?.length && !m.searchProvider) return null;
  const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };
  const label = m.searchProvider === 'google' ? 'Searched Google' : m.searchProvider === 'wikipedia' ? 'Searched Wikipedia (Google search needs a paid key)'
    : m.searchProvider === 'failed' ? 'Web search could not be done this time' : 'Pages read';
  return (
    <div className="mt-4 text-xs" aria-label="Sources">
      <div className="mb-1.5 flex items-center gap-1.5 text-ink-3"><Globe aria-hidden className="h-3.5 w-3.5" />{label}</div>
      {m.sources?.length > 0 && (
        <ol className="flex flex-wrap gap-1.5">
          {m.sources.map((x, i) => (
            <li key={x.url}>
              <a href={x.url} target="_blank" rel="noopener noreferrer nofollow" title={x.url}
                className="inline-flex h-7 max-w-[16rem] items-center gap-1.5 truncate rounded-full border border-line bg-surface-2 px-2.5 text-ink-2 transition duration-fast hover:border-lumen-500/50 hover:text-ink">
                <span className="tabular text-ink-3">{i + 1}</span><span className="truncate">{x.title || host(x.url)}</span>
              </a>
            </li>
          ))}
        </ol>
      )}
      {m.searchSuggestions && (
        <iframe title="Google search suggestions" sandbox="allow-popups allow-popups-to-escape-sandbox" srcDoc={m.searchSuggestions}
          className="mt-2 h-14 w-full rounded-lg border-0 bg-white" />
      )}
    </div>
  );
}

// PDF citation chips: hover (or focus) to preview the cited passage from that page.
function Citations({ items }) {
  return (
    <div className="mt-4 flex flex-wrap gap-1.5">
      {items.map((c) => (
        <Tooltip key={`${c.document}-${c.page}`} content={c.snippet ? (
          <span className="block max-w-xs whitespace-normal py-0.5 font-normal leading-relaxed">
            <span className="mb-1 block text-2xs font-semibold uppercase tracking-wider opacity-70">{c.name} · {c.unit === 'part' ? 'part' : 'page'} {c.page}</span>
            {c.snippet.length > 240 ? `${c.snippet.slice(0, 240)}…` : c.snippet}
          </span>
        ) : null}>
          <span tabIndex={0} title={c.snippet} className="inline-flex h-7 cursor-default items-center gap-1.5 rounded-full border border-line bg-surface-2 px-2.5 text-xs text-ink-2 transition duration-fast hover:border-lumen-500/50 hover:text-ink">
            <FileText aria-hidden className="h-3.5 w-3.5 text-lumen-600 dark:text-lumen-400" />{c.name}, {c.unit === 'part' ? 'part' : 'p.'} <span className="tabular">{c.page}</span>
          </span>
        </Tooltip>
      ))}
    </div>
  );
}

// "Thinking": the orb swirls while the first words are on their way.
function Thinking({ botName, writing }) {
  return (
    <div className="flex h-8 items-center gap-2.5" role="status" aria-live="polite">
      <Orb state="thinking" size={18} label="" />
      <span className="thinking-text text-sm">{botName} is {writing ? 'writing' : 'thinking'}…</span>
    </div>
  );
}

export default function Message({
  message: m, botName, streaming, isLast, onRegenerate, onRate, onSuggestion, onBranch, busy, canEdit, onEdit, onSpeak,
  chatId, languages = [], defaultLanguage, onCommentSaved, question = '',
  onRewrite, onReact, onBookmark, onPin, pinned, onFork, onThread, onOpenChat, streamSpeed = 'natural', inThread = false, onCanvas,
  inRoom = false, roomLang = '', isHost = false, onRemove,
}) {
  const [copied, setCopied] = useState(false);
  const { user: viewer } = useAuth();
  // Which panel is open under this message: feedback (after thumbs down), translate, calendar, rewrite, compare.
  const [panel, setPanel] = useState(null);
  const { feature } = useSite();
  const toggle = (name) => setPanel((p) => (p === name ? null : name));
  const [editing, setEditing] = useState(null);
  const isUser = m.role === 'user';
  const text = useSmoothText(m.content ?? '', !isUser && streaming && streamSpeed === 'natural');
  // Phase E: the fact-check badge, and the unsure phrases marked inside the reply.
  const [check, setCheck] = useState(m.factCheck ?? null);
  const [flags, setFlags] = useState(null);
  const [autoCheck, setAutoCheck] = useState(false);
  const replyRef = useRef(null);
  useEffect(() => { setCheck(m.factCheck ?? null); }, [m.factCheck]);
  useEffect(() => {
    if (!check?.flags || flags || streaming || !chatId) return undefined;
    let live = true;
    api(`/api/chats/${chatId}/messages/${m.id}/why`).then((r) => { if (live) setFlags(r.why.factCheck?.flags ?? []); }).catch(() => {});
    return () => { live = false; };
  }, [check, flags, streaming, chatId, m.id]);
  useEffect(() => { if (!streaming) markPhrases(replyRef.current, flags); }, [flags, text, streaming]);
  const onChecked = (f) => {
    setCheck({ verdict: f.verdict, confidence: f.confidence, issues: f.issues.length, flags: f.flags.length });
    setFlags(f.flags);
  };
  const versions = m.branch?.count > 1 && (
    <span className="tabular mr-1 inline-flex items-center text-xs text-ink-3">
      <Act label="Previous version" disabled={busy || m.branch.index === 0} onClick={() => onBranch(m, m.branch.index - 1)}><ChevronLeft className={I} /></Act>
      {m.branch.index + 1}/{m.branch.count}
      <Act label="Next version" disabled={busy || m.branch.index === m.branch.count - 1} onClick={() => onBranch(m, m.branch.index + 1)}><ChevronRight className={I} /></Act>
    </span>
  );
  const saveItem = onBookmark && { label: m.bookmarked ? 'Remove from Saved' : 'Save message', icon: Bookmark, pressed: Boolean(m.bookmarked), onClick: () => onBookmark(m) };
  const pinItem = onPin && { label: pinned ? 'Unpin from chat' : 'Pin to top of chat', icon: Pin, pressed: Boolean(pinned), onClick: () => onPin(m) };
  const common = [
    // Phase Z2: the room's host (or an admin) can remove anyone's message.
    { label: 'Remove from the room', icon: Trash2, danger: true, onClick: () => onRemove?.(m), hidden: !inRoom || !onRemove || !(isHost || viewer?.role === 'admin') || m.removed || streaming, separator: true },
    { label: 'Copy to a new chat from here', icon: GitBranch, onClick: () => onFork?.(m), hidden: !onFork || streaming, separator: true },
    { label: 'Open a side thread about this', icon: MessagesSquare, onClick: () => onThread?.(m), hidden: !onThread || inThread || !feature('threads') || !m.content },
    { label: 'Compare versions', icon: GitCompare, onClick: () => toggle('compare'), hidden: !(m.branch?.count > 1) },
    { label: 'Open in canvas', icon: PanelRight, onClick: () => onCanvas?.(m), hidden: !onCanvas || isUser || !m.content || streaming || !feature('canvas') },
    { label: 'Show in another script (বাংলা / देवनागरी / abc)', icon: Type, onClick: () => toggle('script'), hidden: isUser || !m.content || streaming || !feature('script_toggle') },
    { label: 'Explain to my parents', icon: Users, onClick: () => toggle('parents'), hidden: isUser || !m.content || streaming || !feature('explain_parents') },
    { label: 'Report this reply', icon: Flag, danger: true, separator: true, onClick: () => toggle('report'), hidden: isUser || !m.content || streaming || !feature('report_reply') },
  ];

  if (m.removed) {
    return <p id={`m-${m.id}`} className="text-center text-xs italic text-ink-3">A message was removed by the room's host.</p>;
  }
  if (isUser) {
    // Editing a question saves it as a new version and gets a fresh answer; the original stays.
    if (editing !== null) {
      const save = () => { const t = editing.trim(); setEditing(null); if (t && t !== m.content) onEdit(m, t); };
      return (
        <div id={`m-${m.id}`} className="flex flex-col items-end gap-2">
          <Textarea aria-label="Edit your message" autoFocus value={editing} onChange={(e) => setEditing(e.target.value)} rows={3} maxLength={8000}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); save(); } if (e.key === 'Escape') setEditing(null); }}
            className="max-w-[85%] rounded-2xl px-4 py-2.5 text-[0.95rem]" />
          <div className="flex gap-2">
            <Button size="sm" variant="ghost" onClick={() => setEditing(null)}>Cancel</Button>
            <Button size="sm" onClick={save}>Send</Button>
          </div>
        </div>
      );
    }
    const other = inRoom && !canEdit && !m.pending;
    return (
      <div id={`m-${m.id}`} data-user-msg className={cn('group/msg flex scroll-mt-24 flex-col gap-1', other ? 'items-start' : 'items-end')}>
        {m.anonymous ? <span className="inline-flex items-center gap-1 text-xs text-ink-3"><EyeOff aria-hidden className="h-3 w-3" />Anonymous</span>
          : m.author?.name && (other
            ? <span className="flex items-center gap-2 text-xs font-medium text-ink-2"><Avatar name={m.author.name} size={22} />{m.author.name}</span>
            : <span className="text-xs font-medium text-ink-3">{m.author.name}</span>)}
        {m.images?.length > 0 && (
          <div className="flex max-w-[85%] flex-wrap justify-end gap-1.5">
            {m.images.map((i) => <ChatImage key={i.id} image={i} />)}
          </div>
        )}
        <div data-private className={cn('msg-text max-w-[85%] whitespace-pre-wrap rounded-2xl border border-line px-4 py-2.5 text-[0.95rem] leading-relaxed text-ink shadow-xs', other ? 'ml-[30px] rounded-tl-md bg-surface-1' : 'rounded-br-md bg-surface-2 dark:bg-surface-3')}>{m.content}</div>
        {inRoom && roomLang && !canEdit && m.content && <div className="max-w-[85%]"><RoomTranslated chatId={chatId} messageId={m.id} language={roomLang} /></div>}
        <Attachments items={m.attachments} />
        <div className={ACTIONS}>
          {versions}
          {canEdit && <Act label="Edit message" disabled={busy} onClick={() => setEditing(m.content)}><Pencil className={I} /></Act>}
          <MoreMenu items={[saveItem, pinItem, ...common].filter(Boolean)} />
        </div>
        {panel === 'compare' && <div className="w-full max-w-[85%]"><VersionDiff chatId={chatId} m={m} onClose={() => setPanel(null)} /></div>}
      </div>
    );
  }

  const copy = async () => {
    trackEvent('copy_reply');
    try { await navigator.clipboard.writeText(m.content); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* not allowed */ }
  };
  const stats = !streaming && m.content ? readStats(m.content) : null;
  const done = m.status === 'complete';
  const tools = [
    { label: 'Rewrite', icon: Sparkles, onClick: () => toggle('rewrite'), disabled: busy, hidden: !done || !onRewrite || !feature('rewrite') || !m.content },
    { label: 'Translate', icon: Languages, onClick: () => toggle('translate'), hidden: !done || !languages.length || !feature('translate') },
    { label: 'Add to calendar', icon: CalendarPlus, onClick: () => toggle('calendar'), hidden: !done || !feature('calendar') },
    { label: 'Save as a Gmail draft', icon: Mail, onClick: () => toggle('gmail'), hidden: !done || !feature('integrations') || !m.content },
    { label: 'Fact check with a second model', icon: ShieldCheck, onClick: () => { setAutoCheck(true); setPanel('why'); }, hidden: !done || !feature('fact_check') || !m.content || Boolean(check) },
    { label: 'Why did it say that?', icon: HelpCircle, onClick: () => { setAutoCheck(false); toggle('why'); }, hidden: !done || !m.content },
    ...(saveItem ? [{ ...saveItem, separator: true }] : []),
    ...(pinItem ? [pinItem] : []),
    ...common,
  ];
  return (
    <div id={`m-${m.id}`} className="group/msg flex scroll-mt-24 gap-3">
      <span className="mt-0.5 hidden sm:block"><BotAvatar settings={viewer?.settings} botName={botName} /></span>
      <div className="min-w-0 flex-1">
        {/* Only rewrites are "versions"; reminders, decisions, recaps and game posts are not. */}
        {m.variant && VARIANT_LABELS[m.variant] && <span className="mb-1.5 inline-flex items-center gap-1 rounded-full border border-line bg-surface-1 px-2 py-0.5 text-2xs font-medium text-ink-2"><Sparkles aria-hidden className="h-3 w-3" />{VARIANT_LABELS[m.variant]} version</span>}
        {text ? (
          <div ref={replyRef} className={cn('reply', streaming && 'caret streaming-fade')} data-reply={m.id} data-private><RichMarkdown text={text} chatId={chatId} messageId={m.id} streaming={streaming} context={{ question, onChoice: isLast && !busy ? onSuggestion : null, roomVote: inRoom && feature('story_voting') }} /></div>
        ) : streaming ? (
          <Thinking botName={botName} writing={streamSpeed === 'instant'} />
        ) : null}
        {inRoom && roomLang && !streaming && m.content && done && <RoomTranslated chatId={chatId} messageId={m.id} language={roomLang} />}
        {m.status === 'stopped' && <p className="mt-2 text-xs text-ink-3">Stopped.</p>}
        {m.status === 'error' && (
          <p role="alert" className="mt-2 flex items-start gap-2 rounded-lg border border-danger/25 bg-danger/10 px-3 py-2 text-sm text-ink">
            <AlertCircle aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-danger" />
            <span>{m.error?.message ?? 'Something went wrong.'} <span className="text-ink-2">Use Regenerate to try again.</span></span>
          </p>
        )}
        {m.citations?.length > 0 && <Citations items={m.citations} />}
        {!streaming && <Sources m={m} />}
        {!streaming && <FactBadge check={check} onOpen={() => toggle('why')} />}
        {m.thread?.summary && <ThreadSummary thread={m.thread} onOpen={(id) => onOpenChat?.(id)} />}
        {!streaming && (
          <div className={cn(ACTIONS, 'mt-2 -ml-1.5', isLast && '[@media(hover:hover)]:opacity-100')}>
            {versions}
            {m.content && <Act label={copied ? 'Copied' : 'Copy'} onClick={copy}>{copied ? <Check className={cn(I, 'text-success')} /> : <Copy className={I} />}</Act>}
            {m.content && onSpeak && feature('voice') && <Act label="Read aloud" onClick={() => { trackEvent('read_aloud'); onSpeak(m.content); }}><Volume2 className={I} /></Act>}
            <Act label="Regenerate" disabled={busy} onClick={() => onRegenerate(m)}><RefreshCw className={I} /></Act>
            {done && (
              <>
                <Act label="Good reply" aria-pressed={m.myRating === 'up'} active={m.myRating === 'up'} onClick={() => onRate(m, m.myRating === 'up' ? null : 'up')}><ThumbsUp className={I} /></Act>
                <Act label="Bad reply" aria-pressed={m.myRating === 'down'} active={m.myRating === 'down'} onClick={() => { const down = m.myRating !== 'down'; onRate(m, down ? 'down' : null); setPanel(down ? 'feedback' : null); }}><ThumbsDown className={I} /></Act>
                {m.myRating === 'down' && panel !== 'feedback' && <Act label={m.myComment ? 'Edit your feedback' : 'Say what went wrong'} onClick={() => setPanel('feedback')}><MessageSquareText className={I} /></Act>}
              </>
            )}
            {onReact && <ReactionBar m={m} onReact={onReact} />}
            <MoreMenu items={tools} />
            {stats && stats.words >= 150 && <span className="tabular ml-2 text-2xs text-ink-3">{stats.words.toLocaleString(numLocale())} words · {stats.minutes} min read</span>}
          </div>
        )}
        {!streaming && panel === 'feedback' && <FeedbackPanel chatId={chatId} message={m} onSaved={(c) => onCommentSaved?.(m, c)} onClose={() => setPanel(null)} />}
        {!streaming && panel === 'rewrite' && <RewritePanel busy={busy} onRewrite={(opts) => onRewrite(m, opts)} onClose={() => setPanel(null)} />}
        {!streaming && panel === 'compare' && <VersionDiff chatId={chatId} m={m} onClose={() => setPanel(null)} />}
        {!streaming && panel === 'translate' && <TranslatePanel chatId={chatId} message={m} languages={languages} defaultLanguage={defaultLanguage} Markdown={Markdown} onClose={() => setPanel(null)} />}
        {!streaming && panel === 'calendar' && <CalendarPanel chatId={chatId} message={m} onClose={() => setPanel(null)} />}
        {!streaming && panel === 'gmail' && <GmailPanel chatId={chatId} message={m} onClose={() => setPanel(null)} />}
        {!streaming && panel === 'why' && <WhyPanel chatId={chatId} message={m} canCheck={feature('fact_check')} startCheck={autoCheck} onChecked={onChecked} onClose={() => setPanel(null)} />}
        {!streaming && panel === 'script' && <ScriptPanel chatId={chatId} message={m} onClose={() => setPanel(null)} />}
        {!streaming && panel === 'report' && <ReportPanel chatId={chatId} messageId={m.id} onClose={() => setPanel(null)} />}
        {!streaming && panel === 'parents' && <ParentsPanel chatId={chatId} message={m} defaultLanguage={defaultLanguage} onClose={() => setPanel(null)} />}
        {!streaming && isLast && m.suggestions?.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2" data-private>
            {m.suggestions.map((s) => (
              <button key={s} type="button" disabled={busy} onClick={() => onSuggestion(s)}
                className="rounded-full border border-line bg-surface-2 px-3 py-1.5 text-left text-xs text-ink-2 shadow-xs transition duration-fast hover:border-lumen-500/50 hover:text-ink active:scale-[0.97] disabled:opacity-45">
                {s}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
