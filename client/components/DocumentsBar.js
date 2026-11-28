'use client';
import { FileText, Paperclip, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { getSocket } from '@/lib/socket';

const STATUS = { processing: 'Reading…', ready: 'Ready', failed: 'Failed' };

// PDFs this chat answers from. The owner attaches (📎) and detaches (✕); everyone in the chat sees them.
export default function DocumentsBar({ chatId, isOwner }) {
  const [docs, setDocs] = useState([]);
  const [error, setError] = useState('');
  const input = useRef(null);

  useEffect(() => {
    setDocs([]);
    setError('');
    if (!chatId) return undefined;
    api(`/api/chats/${chatId}/documents`).then((r) => setDocs(r.documents)).catch(() => {});
    const onUpdated = ({ document }) => setDocs((list) => list.map((d) => (d.id === document.id ? document : d)));
    const socket = getSocket();
    socket.on('document:updated', onUpdated);
    return () => socket.off('document:updated', onUpdated);
  }, [chatId]);

  async function upload(file) {
    if (!file) return;
    setError('');
    const form = new FormData();
    form.append('file', file);
    form.append('chatId', chatId);
    try {
      const r = await api('/api/documents', { method: 'POST', form });
      setDocs((list) => [...list, r.document]);
    } catch (err) {
      setError(err.message);
    } finally {
      if (input.current) input.current.value = '';
    }
  }

  // A PDF dropped anywhere on the chat (ChatView sends it here).
  useEffect(() => {
    const onDrop = (e) => { if (e.detail.chatId === chatId) upload(e.detail.file); };
    window.addEventListener('lumen:upload-pdf', onDrop);
    return () => window.removeEventListener('lumen:upload-pdf', onDrop);
  });

  async function detach(doc) {
    try {
      const r = await api(`/api/chats/${chatId}/documents/${doc.id}`, { method: 'DELETE' });
      setDocs(r.documents);
    } catch (err) {
      setError(err.message);
    }
  }

  if (!chatId || (!isOwner && docs.length === 0)) return null;
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-wrap items-center gap-1.5 px-4 pb-1 pt-2 text-xs">
      {docs.map((d) => (
        <span key={d.id} title={d.error || `${d.pages} pages`}
          className={`inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 ${d.status === 'failed' ? 'border-danger/30 bg-danger/10 text-danger' : 'border-line bg-surface-2 text-ink-2'}`}>
          <FileText aria-hidden className="h-3.5 w-3.5 shrink-0 text-lumen-600 dark:text-lumen-400" /><span className="max-w-[12rem] truncate">{d.name}</span>
          <span className={d.status === 'processing' ? 'animate-pulse text-ink-3' : 'text-ink-3'}>· {STATUS[d.status]}</span>
          {isOwner && <button type="button" aria-label={`Remove ${d.name} from this chat`} onClick={() => detach(d)} className="-mr-1 grid h-5 w-5 place-items-center rounded-full hover:bg-ink/10"><X aria-hidden className="h-3 w-3" /></button>}
        </span>
      ))}
      {isOwner && (
        <>
          <input ref={input} type="file" accept="application/pdf,.pdf,.docx,.txt,.md,.csv,.tsv,.json,image/png,image/jpeg,image/webp" className="hidden" aria-label="Choose a file to chat with" onChange={(e) => upload(e.target.files?.[0])} />
          <button type="button" onClick={() => input.current?.click()} className="inline-flex h-7 items-center gap-1.5 rounded-full border border-dashed border-line-strong px-2.5 text-ink-3 transition hover:border-lumen-500/60 hover:text-ink"><Paperclip aria-hidden className="h-3.5 w-3.5" />Add a file</button>
        </>
      )}
      {docs.some((d) => d.status === 'failed') && <span className="w-full text-danger">{docs.find((d) => d.status === 'failed').error}</span>}
      {error && <span role="alert" className="w-full text-danger">{error}</span>}
    </div>
  );
}
