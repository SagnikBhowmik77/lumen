'use client';
import { imageUrl } from '@/lib/images';
import { Users } from 'lucide-react';
import { X as XClose } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { Button, Avatar } from './ui';
import { RoomRules } from './RoomTools';

// Group room: the owner shares an invite link and manages members; members see who is in it.
export default function RoomDialog({ chatId, open, onClose, onRoomChanged }) {
  const [room, setRoom] = useState(null);
  const [link, setLink] = useState('');
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');
  const load = () => api(`/api/chats/${chatId}/room`).then((r) => setRoom(r.room)).catch((err) => setError(err.message));
  useEffect(() => { if (open) { setLink(''); setError(''); load(); } }, [open, chatId]); // eslint-disable-line react-hooks/exhaustive-deps

  const run = async (fn) => {
    setError('');
    try { await fn(); } catch (err) { setError(err.message); }
  };
  const makeLink = () => run(async () => {
    const r = await api(`/api/chats/${chatId}/room/invite`, { method: 'POST' });
    // The link points at this web app, wherever it is running.
    setLink(`${window.location.origin}/join/${r.token}`);
    setRoom(r.room);
  });
  const revoke = () => run(async () => { const r = await api(`/api/chats/${chatId}/room/invite`, { method: 'DELETE' }); setRoom(r.room); setLink(''); });
  const remove = (m) => run(async () => { await api(`/api/chats/${chatId}/room/members/${m.id}`, { method: 'DELETE' }); await load(); });
  const close = () => run(async () => {
    if (!window.confirm('Close the room? Everyone else loses access straight away.')) return;
    await api(`/api/chats/${chatId}/room`, { method: 'DELETE' });
    await load();
  });
  const copy = async () => { try { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* not allowed */ } };

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 grid animate-fade-in place-items-center bg-stone-950/40 p-3 backdrop-blur-[2px]" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Group room" onClick={(e) => e.stopPropagation()} className="max-h-[90dvh] w-full max-w-md overflow-y-auto overscroll-contain rounded-2xl border border-line bg-surface-2 p-5 shadow-lg animate-fade-up">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="flex items-center gap-2 font-semibold"><Users aria-hidden className="h-4 w-4 text-lumen-600 dark:text-lumen-400" />Group room</h2>
          <Button variant="ghost" onClick={onClose} aria-label="Close" className="px-2 py-1"><XClose aria-hidden className="h-4 w-4" /></Button>
        </div>
        {error && <p role="alert" className="mb-3 text-sm text-red-600 dark:text-red-400">{error}</p>}
        {!room ? <p className="text-sm text-stone-500">Loading…</p> : (
          <div className="space-y-4 text-sm">
            {room.isOwner && (
              <section className="space-y-2">
                <p className="text-stone-600 dark:text-stone-400">Invite up to {room.maxMembers} people. Everyone sees the chat live and can ask questions; nobody&apos;s private memories are used here.</p>
                {link ? (
                  <div className="flex gap-2">
                    <input readOnly value={link} aria-label="Invite link" onFocus={(e) => e.target.select()} className="w-full rounded-lg border border-stone-300 bg-stone-50 px-2 py-1.5 text-xs dark:border-stone-700 dark:bg-stone-950" />
                    <Button onClick={copy}>{copied ? 'Copied' : 'Copy'}</Button>
                  </div>
                ) : (
                  <Button onClick={makeLink}>{room.inviteActive ? 'Make a new invite link' : 'Create invite link'}</Button>
                )}
                {room.inviteActive && !link && <p className="text-xs text-stone-500">A link is active. A new one replaces it, and the old link stops working.</p>}
                {room.inviteActive && <Button variant="ghost" className="px-0 text-xs" onClick={revoke}>Turn off the invite link</Button>}
              </section>
            )}
            <section>
              <h3 className="mb-1.5 font-medium">People</h3>
              <ul className="space-y-1">
                <li className="flex justify-between rounded-lg px-2 py-1.5"><span>{room.owner.name}</span><span className="text-xs text-stone-500">owner</span></li>
                {room.members.map((m) => (
                  <li key={m.id} className="flex items-center justify-between rounded-lg px-2 py-1.5 hover:bg-stone-100 dark:hover:bg-stone-800">
                    <span className="flex min-w-0 items-center gap-2"><Avatar name={m.name} src={m.avatarUrl ? imageUrl(m.avatarUrl) : null} size={24} /><span className="min-w-0"><span className="block truncate">{m.name}</span>{m.statusLine && <span className="block truncate text-xs text-ink-3">{m.statusLine}</span>}</span></span>
                    {room.isOwner && <Button variant="ghost" className="px-2 py-0.5 text-xs text-red-600" onClick={() => remove(m)}>Remove</Button>}
                  </li>
                ))}
                {room.members.length === 0 && <li className="px-2 text-stone-500">Nobody has joined yet.</li>}
              </ul>
            </section>
            {room.enabled && room.settings && (
              <RoomRules chatId={chatId} room={room} onSaved={(settings) => { setRoom((r) => ({ ...r, settings })); onRoomChanged?.(settings); }} />
            )}
            {room.isOwner && room.enabled && room.members.length > 0 && (
              <Button variant="outline" className="text-red-600" onClick={close}>Close the room</Button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
