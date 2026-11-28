'use client';
import { clockOpts, dateLocale } from '@/lib/format';
// The chat's ⋯ menu: export (Markdown, text, PDF via print), public share links, and for a
// temporary chat, delete it now.
import { useEffect, useState } from 'react';
import { API_URL, api, getToken } from '@/lib/api';
import { markdownToHtml } from '@/lib/markdown';
import { Copy, Download, ExternalLink, FileDown, FileText, GraduationCap, Layers, Link2, ListChecks, MoreHorizontal, Send, Trash2 } from 'lucide-react';
import { Button, Dropdown, IconButton, Modal } from './ui';
import { useSite } from '@/lib/site';
import { SendSummaryDialog } from './DeveloperPanels';

async function download(chatId, format) {
  const res = await fetch(`${API_URL}/api/chats/${chatId}/export?format=${format}`, { headers: { authorization: `Bearer ${getToken()}` } });
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.error?.message ?? 'Export failed');
  const name = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '')?.[1] ?? `chat.${format}`;
  const url = URL.createObjectURL(await res.blob());
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// PDF: a clean printable page; the browser's print dialog saves it as PDF (any language prints right).
function printChat(chat, messages, botName, userName) {
  const w = window.open('', '_blank');
  if (!w) throw new Error('Allow pop-ups for Lumen to save as PDF');
  const rows = messages.filter((m) => m.content?.trim()).map((m) => `
    <section class="${m.role}"><h3>${esc(m.role === 'assistant' ? botName : (m.author?.name ?? userName))}</h3>
    ${m.role === 'assistant' ? markdownToHtml(m.content) : `<p>${esc(m.content).replace(/\n/g, '<br>')}</p>`}</section>`).join('');
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(chat.title)}</title><style>
    body{font:14px/1.6 system-ui,'Noto Sans','Noto Sans Bengali','Noto Sans Devanagari',sans-serif;max-width:720px;margin:32px auto;color:#1c1917;padding:0 16px}
    h1{font-size:22px;margin:0 0 4px} .note{color:#78716c;font-size:12px;margin-bottom:24px}
    section{margin:0 0 18px;break-inside:avoid-page} section h3{font-size:12px;color:#92400e;margin:0 0 4px}
    section.user{background:#fef3c7;border-radius:10px;padding:8px 12px} pre{background:#f5f5f4;padding:8px;border-radius:6px;white-space:pre-wrap}
    table{border-collapse:collapse} td,th{border:1px solid #d6d3d1;padding:4px 8px}
  </style></head><body><h1>${esc(chat.title)}</h1><div class="note">Exported from Lumen on ${esc(new Date().toLocaleString(dateLocale(), clockOpts()))}. Replies were written by AI and can contain mistakes.</div>${rows}</body></html>`);
  w.document.close();
  w.focus();
  setTimeout(() => w.print(), 300);
}

function ShareDialog({ chat, onClose }) {
  const [shares, setShares] = useState(null);
  const [status, setStatus] = useState('');
  useEffect(() => { api(`/api/chats/${chat.id}/shares`).then((r) => setShares(r.shares)).catch((err) => setStatus(err.message)); }, [chat.id]);
  const create = async () => {
    setStatus('');
    try { const r = await api(`/api/chats/${chat.id}/share`, { method: 'POST' }); setShares((s) => [r.share, ...(s ?? [])]); } catch (err) { setStatus(err.message); }
  };
  const remove = async (s) => {
    try { await api(`/api/shares/${s.token}`, { method: 'DELETE' }); setShares((list) => list.filter((x) => x.token !== s.token)); } catch (err) { setStatus(err.message); }
  };
  const link = (s) => `${window.location.origin}/share/${s.token}`;
  return (
    <Modal open onOpenChange={(o) => { if (!o) onClose(); }} title="Share a read-only link" description="Anyone with the link can read this chat as it is now, marked as AI-generated. Messages you send later stay private. Remove a link at any time.">
      <div className="text-sm">
        <Button onClick={create}><Link2 aria-hidden className="h-4 w-4" />Create link</Button>
        {status && <p role="alert" className="mt-2 text-ink-2">{status}</p>}
        <ul className="mt-4 space-y-2">
          {shares?.map((s) => (
            <li key={s.token} className="rounded-xl border border-line bg-surface-1 p-2.5">
              <input readOnly value={link(s)} aria-label="Share link" className="h-8 w-full rounded-md border border-line bg-surface-2 px-2 font-mono text-xs text-ink" onFocus={(e) => e.target.select()} />
              <div className="mt-1.5 flex items-center gap-1 text-xs text-ink-3">
                <span className="tabular">{s.messages} messages · {s.views} views · {new Date(s.createdAt).toLocaleDateString(dateLocale())}</span>
                <Button size="xs" variant="ghost" className="ml-auto" onClick={() => navigator.clipboard.writeText(link(s)).then(() => setStatus('Link copied.')).catch(() => {})}><Copy aria-hidden className="h-3.5 w-3.5" />Copy</Button>
                <a className="inline-flex h-7 items-center gap-1 rounded-md px-2 font-medium text-ink-2 hover:bg-ink/[0.06] hover:text-ink" href={link(s)} target="_blank" rel="noopener noreferrer"><ExternalLink aria-hidden className="h-3.5 w-3.5" />Open</a>
                <Button size="xs" variant="ghost" className="text-danger hover:text-danger" onClick={() => remove(s)}>Remove</Button>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </Modal>
  );
}

export default function ChatMenu({ chat, messages, botName, userName, canShare, onDeleteTemporary, onError }) {
  const [sharing, setSharing] = useState(false);
  const [summarising, setSummarising] = useState(false);
  const run = (fn) => async () => { try { await fn(); } catch (err) { onError(err.message); } };
  // Phase H: notes, flashcards or a quiz made from this chat, opened on the Learn page.
  const { feature } = useSite();
  const [making, setMaking] = useState('');
  const learnFrom = (kind, label) => run(async () => {
    setMaking(label);
    try {
      const r = await api(`/api/learn/${kind}`, { method: 'POST', body: { chatId: chat.id } });
      const item = r.note ?? r.deck ?? r.quiz;
      window.location.assign(`/learn?tab=${kind}&open=${item.id}`);
    } finally { setMaking(''); }
  });
  const items = [
    ['Export as Markdown', run(() => download(chat.id, 'md')), FileDown],
    ['Export as text', run(() => download(chat.id, 'txt')), FileText],
    ['Save as PDF', run(() => printChat(chat, messages, botName, userName)), Download],
    ...(canShare ? [['Share link…', () => setSharing(true), Link2, true]] : []),
    ...(feature('learning') && chat.messageCount > 0 ? [
      ['Make notes & to-dos', learnFrom('notes', 'Making notes…'), ListChecks, true],
      ['Make flashcards', learnFrom('decks', 'Making flashcards…'), Layers],
      ['Quiz me on this chat', learnFrom('quizzes', 'Writing a quiz…'), GraduationCap],
    ] : []),
    ...(feature('webhooks') && chat.messageCount > 0 ? [['Send summary to Discord/Slack…', () => setSummarising(true), Send, true]] : []),
    ...(chat.temporary ? [['Delete this temporary chat now', run(onDeleteTemporary), Trash2, true]] : []),
  ];
  return (
    <div className="relative flex shrink-0 items-center">
      {making && <span role="status" className="mr-1 animate-pulse text-xs text-ink-3">{making}</span>}
      <Dropdown.Root modal={false}>
        <Dropdown.Trigger asChild><IconButton label="Chat options"><MoreHorizontal className="h-[18px] w-[18px]" /></IconButton></Dropdown.Trigger>
        <Dropdown.Content className="w-64">
          {items.map(([label, onClick, Icon, sep], i) => (
            <span key={label} className="contents">
              {sep && i > 0 && <Dropdown.Separator />}
              <Dropdown.Item icon={Icon} danger={label.startsWith('Delete')} onSelect={onClick}>{label}</Dropdown.Item>
            </span>
          ))}
        </Dropdown.Content>
      </Dropdown.Root>
      {sharing && <ShareDialog chat={chat} onClose={() => setSharing(false)} />}
      {summarising && <SendSummaryDialog chat={chat} onClose={() => setSummarising(false)} />}
    </div>
  );
}
