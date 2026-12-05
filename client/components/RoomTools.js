'use client';
import { numLocale } from '@/lib/format';
import { X as XClose } from 'lucide-react';
// Phase J: group room tools. The host's rules (when the AI answers, AI limit, anonymous questions,
// evening recap, templates), the room bar (catch me up, decide, to-dos, bill splitter, recap,
// anonymous, read the room in my language), live to-dos, the bill splitter, translations of other
// people's messages, and story-choice voting.
import { useEffect, useMemo, useState } from 'react';
import { api } from '@/lib/api';
import { getSocket } from '@/lib/socket';
import { Markdown } from '@/lib/markdown';
import { useSite } from '@/lib/site';
import { isImageFile, uploadImage } from '@/lib/images';
import { Bot, Camera, Play, CheckSquare, Compass, EyeOff as Hidden, Gamepad2, Moon, Vote, Wallet, X } from 'lucide-react';
import { Avatar, Button } from './ui';
import { imageUrl } from '@/lib/images';

const input = 'w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm dark:border-stone-700 dark:bg-stone-950';
const small = 'inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-line bg-surface-2 px-3 text-xs font-medium text-ink-2 transition hover:border-line-strong hover:text-ink disabled:opacity-50';
const ic = 'h-3.5 w-3.5';
export const AI_MODE_TEXT = {
  always: 'Lumen answers every message',
  mention: 'Lumen answers only when someone writes @Lumen',
  host: 'Lumen answers only the host (teacher mode)',
  paused: 'Lumen is paused',
};
const TEMPLATES = [['study', 'Study group'], ['trip', 'Trip'], ['project', 'Project'], ['friends', 'Friends']];
export const SKIPPED_TEXT = {
  ai_paused: 'The host has paused Lumen in this room; your message was posted.',
  host_only: 'In this room Lumen answers only the host; your message was posted.',
  room_ai_limit: "The room's AI limit for today is used up; your message was posted.",
  not_mentioned: 'Posted. Write @Lumen when you want the AI to answer.',
};

// ---------------------------------------------------------------------------------------------
// The room's rules: the host changes them, everyone can read them.

export function RoomRules({ chatId, room, onSaved }) {
  const { feature } = useSite();
  const [s, setS] = useState(room.settings);
  const [state, setState] = useState('');
  useEffect(() => { setS(room.settings); }, [room.settings]);
  if (!feature('room_controls')) return null;
  if (!room.isOwner) {
    return (
      <section aria-label="Room rules" className="rounded-lg bg-stone-50 p-2 text-xs dark:bg-stone-950">
        <p className="flex items-center gap-1.5"><Bot aria-hidden className="h-3.5 w-3.5 shrink-0 text-ink-3" />{AI_MODE_TEXT[s.aiMode]}{s.aiLimit ? ` · up to ${s.aiLimit} AI replies a day` : ''}{s.allowAnonymous ? ' · anonymous questions allowed' : ''}</p>
        {s.rules && <p className="mt-1.5 whitespace-pre-wrap text-ink-2">{s.rules}</p>}
      </section>
    );
  }
  // Shown at once; put back if saving fails.
  async function save(patch) {
    const before = s;
    setS((x) => ({ ...x, ...patch }));
    setState('saving');
    try {
      const r = await api(`/api/chats/${chatId}/room/settings`, { method: 'PATCH', body: patch });
      setS(r.settings); onSaved?.(r.settings); setState('saved');
    } catch (err) { setS(before); setState(err.message); }
  }
  async function template(key) {
    setState('saving');
    try { const r = await api(`/api/chats/${chatId}/room/template`, { method: 'POST', body: { template: key } }); setS(r.settings); onSaved?.(r.settings, r.todos); setState('saved'); } catch (err) { setState(err.message); }
  }
  return (
    <section aria-label="Room rules" className="space-y-2">
      <h3 className="font-medium">Room rules (you are the host)</h3>
      <div className="flex flex-wrap gap-1">{TEMPLATES.map(([k, l]) => (
        <button key={k} type="button" onClick={() => template(k)} aria-pressed={s.template === k} className={`${small} ${s.template === k ? 'border-lumen-500 bg-lumen-50 dark:bg-lumen-700/20' : ''}`}>{l}</button>
      ))}</div>
      <label className="block text-xs">When does Lumen answer?
        <select aria-label="When Lumen answers" value={s.aiMode} onChange={(e) => save({ aiMode: e.target.value })} className={input}>
          {Object.entries(AI_MODE_TEXT).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
      </label>
      <label className="block text-xs">AI replies a day in this room
        <input aria-label="Room AI limit" type="number" min={1} max={500} placeholder="No limit" defaultValue={s.aiLimit ?? ''} key={`l${s.aiLimit}`}
          onBlur={(e) => save({ aiLimit: e.target.value ? Number(e.target.value) : null })} className={input} />
      </label>
      {feature('anonymous_questions') && <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={s.allowAnonymous} onChange={(e) => save({ allowAnonymous: e.target.checked })} /> Allow anonymous questions</label>}
      {feature('room_recap') && <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={s.recap} onChange={(e) => save({ recap: e.target.checked })} /> Post a recap at 9 pm every day people talk</label>}
      <label className="block text-xs">Instructions for Lumen in this room
        <textarea aria-label="Room instructions" rows={2} maxLength={1000} defaultValue={s.instructions} key={`i${s.instructions}`} onBlur={(e) => { if (e.target.value !== s.instructions) save({ instructions: e.target.value }); }} className={input} />
      </label>
      <RoomLook s={s} save={save} />
      {state && <p role="status" className="text-xs text-stone-500">{state === 'saving' ? 'Saving…' : state === 'saved' ? 'Saved' : state}</p>}
    </section>
  );
}

// Phase Z1: how the room looks, its rules for people, and the welcome new members see.
function RoomLook({ s, save }) {
  const [busy, setBusy] = useState(false);
  async function pickBanner(file) {
    if (!file || !isImageFile(file)) return;
    setBusy(true);
    try { const up = await uploadImage(file); await save({ banner: up.id }); } finally { setBusy(false); }
  }
  return (
    <div className="space-y-2 border-t border-line pt-3">
      <h4 className="text-xs font-semibold uppercase tracking-wider text-ink-3">Look and welcome</h4>
      <label className="block text-xs">Room icon (an emoji or two letters)
        <input aria-label="Room icon" maxLength={16} defaultValue={s.icon} key={`ic${s.icon}`} placeholder="🏔️" onBlur={(e) => { if (e.target.value !== s.icon) save({ icon: e.target.value.trim() }); }} className={input} />
      </label>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        {s.bannerUrl && <img src={imageUrl(s.bannerUrl)} alt="Room banner" className="h-14 w-28 rounded-md object-cover" />}
        <label className={`${small} cursor-pointer`}><Camera aria-hidden className={ic} />{busy ? 'Uploading…' : s.bannerUrl ? 'Change banner' : 'Add a banner'}
          <input aria-label="Room banner" type="file" accept="image/*" className="hidden" onChange={(e) => pickBanner(e.target.files?.[0])} /></label>
        {s.bannerUrl && <button type="button" className={small} onClick={() => save({ banner: null })}>Remove banner</button>}
      </div>
      <label className="block text-xs">Rules for people in the room
        <textarea aria-label="Room rules text" rows={3} maxLength={1500} defaultValue={s.rules} key={`r${s.rules}`} placeholder="Be kind. Stay on topic. No spam." onBlur={(e) => { if (e.target.value !== s.rules) save({ rules: e.target.value }); }} className={input} />
      </label>
      <label className="block text-xs">Welcome message for new members
        <textarea aria-label="Welcome message" rows={2} maxLength={500} defaultValue={s.welcome} key={`w${s.welcome}`} placeholder="Welcome! Introduce yourself and say hi." onBlur={(e) => { if (e.target.value !== s.welcome) save({ welcome: e.target.value }); }} className={input} />
      </label>
    </div>
  );
}

// Phase Z1: the top of a room: banner, icon, rules (folded), and a one-time welcome for new members.
export function RoomHeader({ room }) {
  const s = room?.settings ?? {};
  const [welcomeSeen, setWelcomeSeen] = useState(true);
  useEffect(() => {
    if (!room?.chatId || room.isOwner || !s.welcome) return;
    try { setWelcomeSeen(localStorage.getItem(`lumen.welcome.${room.chatId}`) === '1'); } catch { setWelcomeSeen(false); }
  }, [room?.chatId, room?.isOwner, s.welcome]);
  if (!room || (!s.bannerUrl && !s.icon && !s.rules && !s.welcome)) return null;
  const dismiss = () => { setWelcomeSeen(true); try { localStorage.setItem(`lumen.welcome.${room.chatId}`, '1'); } catch { /* private mode */ } };
  const people = [room.owner, ...room.members].filter(Boolean);
  return (
    <div aria-label="About this room" className="space-y-3">
      {(s.bannerUrl || s.icon) && (
        <div className="relative overflow-hidden rounded-2xl border border-line bg-surface-1">
          {s.bannerUrl && <img src={imageUrl(s.bannerUrl)} alt="" className="h-28 w-full object-cover sm:h-36" />}
          <div className={`flex items-center gap-3 p-3 ${s.bannerUrl ? 'absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/55 to-transparent pt-8 text-white' : ''}`}>
            {s.icon && <span aria-hidden className="grid h-10 w-10 place-items-center rounded-xl bg-surface-2 text-xl text-ink shadow-sm">{s.icon}</span>}
            <div className="flex -space-x-2">{people.slice(0, 5).map((p) => <span key={p.id} title={p.statusLine ? `${p.name}: ${p.statusLine}` : p.name} className="rounded-full ring-2 ring-surface-1"><Avatar name={p.name} src={p.avatarUrl ? imageUrl(p.avatarUrl) : null} size={26} /></span>)}</div>
          </div>
        </div>
      )}
      {!welcomeSeen && s.welcome && (
        <div role="note" aria-label="Welcome" className="flex items-start gap-3 rounded-xl border border-lumen-500/30 bg-lumen-500/[0.07] p-3 text-sm">
          <p className="min-w-0 flex-1 whitespace-pre-wrap">{s.welcome}</p>
          <button type="button" onClick={dismiss} className={small}>Got it</button>
        </div>
      )}
      {s.rules && (
        <details className="rounded-xl border border-line bg-surface-1 px-3 py-2 text-sm">
          <summary className="cursor-pointer font-medium">Room rules</summary>
          <p className="mt-1.5 whitespace-pre-wrap text-ink-2">{s.rules}</p>
        </details>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Shared to-dos (live for everyone in the room).

export function TodosPanel({ chatId, onClose }) {
  const [todos, setTodos] = useState(null);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    api(`/api/chats/${chatId}/todos`).then((r) => setTodos(r.todos)).catch((err) => setError(err.message));
    const s = getSocket();
    const on = (p) => { if (p.chatId === chatId) setTodos(p.todos); };
    s.on('room:todos', on);
    return () => s.off('room:todos', on);
  }, [chatId]);
  const run = async (fn) => { setError(''); try { setTodos((await fn()).todos); } catch (err) { setError(err.message); } };
  return (
    <aside aria-label="Shared to-dos" className="w-72 shrink-0 overflow-y-auto border-l border-stone-200 p-3 text-sm dark:border-stone-800">
      <div className="mb-2 flex items-center justify-between"><span className="font-medium">Shared to-dos</span>
        <button type="button" aria-label="Close to-dos" onClick={onClose} className="rounded px-1.5 text-stone-500 hover:bg-stone-200 dark:hover:bg-stone-800"><XClose aria-hidden className="h-4 w-4" /></button></div>
      <form onSubmit={(e) => { e.preventDefault(); if (text.trim()) run(() => api(`/api/chats/${chatId}/todos`, { method: 'POST', body: { text: text.trim() } })).then(() => setText('')); }} className="mb-2 flex gap-1">
        <input aria-label="New to-do" value={text} onChange={(e) => setText(e.target.value)} maxLength={200} placeholder="Add a to-do" className={input} />
        <Button type="submit" className="px-2">Add</Button>
      </form>
      {error && <p role="alert" className="mb-1 text-xs text-red-600">{error}</p>}
      {!todos ? <p className="text-xs text-stone-500">Loading…</p> : todos.length === 0 ? <p className="text-xs text-stone-500">Nothing yet.</p> : (
        <ul className="space-y-1">{todos.map((t) => (
          <li key={t.id} className="group flex items-start gap-2">
            <input type="checkbox" aria-label={t.text} className="mt-1 accent-lumen-500" checked={t.done} onChange={(e) => {
              const done = e.target.checked;
              setTodos((l) => l.map((x) => (x.id === t.id ? { ...x, done } : x)));
              run(() => api(`/api/chats/${chatId}/todos/${t.id}`, { method: 'PATCH', body: { done } }));
            }} />
            <span className="min-w-0 flex-1"><span className={t.done ? 'text-stone-400 line-through' : ''}>{t.text}</span>
              <span className="block text-[10px] text-stone-400">{t.done && t.doneBy ? `done by ${t.doneBy}` : t.by ? `added by ${t.by}` : ''}</span></span>
            <button type="button" aria-label={`Delete ${t.text}`} onClick={() => run(() => api(`/api/chats/${chatId}/todos/${t.id}`, { method: 'DELETE' }))} className="invisible text-xs text-red-600 group-hover:visible"><XClose aria-hidden className="h-4 w-4" /></button>
          </li>
        ))}</ul>
      )}
    </aside>
  );
}

// ---------------------------------------------------------------------------------------------
// Bill splitter: read the bill (AI), tick who had what, see who owes whom (sums done exactly).

export function BillDialog({ chatId, people, me, onClose, onPosted }) {
  const [text, setText] = useState('');
  const [bill, setBill] = useState(null);
  const [who, setWho] = useState({});
  const [paidBy, setPaidBy] = useState(me);
  const [split, setSplit] = useState(null);
  const [state, setState] = useState('');
  async function read(file) {
    setState('reading');
    try {
      const body = file ? { imageId: (await uploadImage(file)).id } : { text };
      const r = await api(`/api/chats/${chatId}/bill/read`, { method: 'POST', body });
      setBill(r.bill);
      setWho(Object.fromEntries(r.bill.items.map((_, i) => [i, [...people]])));
      setState('');
    } catch (err) { setState(err.message); }
  }
  const payload = (post) => ({ items: bill.items.map((it, i) => ({ ...it, people: who[i] })), tax: bill.tax, discount: bill.discount, people, paidBy, post });
  async function calc(post = false) {
    setState(post ? 'posting' : 'calculating');
    try {
      const r = await api(`/api/chats/${chatId}/bill/split`, { method: 'POST', body: payload(post) });
      setSplit(r.split); setState('');
      if (post) { onPosted?.(); onClose(); }
    } catch (err) { setState(err.message); }
  }
  useEffect(() => { if (bill) calc(false); }, [bill, who, paidBy]); // eslint-disable-line react-hooks/exhaustive-deps
  const toggle = (i, p) => setWho((w) => ({ ...w, [i]: w[i].includes(p) ? w[i].filter((x) => x !== p) : [...w[i], p] }));
  return (
    <div className="fixed inset-0 z-50 grid animate-fade-in place-items-center bg-stone-950/40 p-3 backdrop-blur-[2px]" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Split a bill" onClick={(e) => e.stopPropagation()} className="flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-line bg-surface-2 shadow-lg animate-fade-up">
        <div className="flex items-center justify-between border-b border-stone-200 px-4 py-3 dark:border-stone-800">
          <h2 className="font-semibold">Split a bill</h2>
          <Button variant="ghost" onClick={onClose} aria-label="Close bill" className="px-2 py-1"><XClose aria-hidden className="h-4 w-4" /></Button>
        </div>
        <div className="space-y-3 overflow-y-auto p-4 text-sm">
          {!bill && (
            <>
              <textarea aria-label="Bill text" rows={5} value={text} onChange={(e) => setText(e.target.value)} placeholder={'Paste the bill, e.g.\nBiryani 600\nKebab 400\nGST 50'} className={input} />
              <div className="flex flex-wrap items-center gap-2">
                <Button disabled={!text.trim() || state === 'reading'} onClick={() => read(null)}>{state === 'reading' ? 'Reading…' : 'Read the bill'}</Button>
                <label className={`${small} cursor-pointer`}><Camera aria-hidden className={ic} />Or a photo<input aria-label="Photo of the bill" type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f && isImageFile(f)) read(f); }} /></label>
              </div>
            </>
          )}
          {bill && (
            <>
              <table className="w-full text-left"><thead><tr><th className="py-1">Item</th><th className="py-1 text-right">₹</th><th className="py-1 pl-3">Who had it</th></tr></thead>
                <tbody>{bill.items.map((it, i) => (
                  <tr key={i} className="border-t border-stone-100 dark:border-stone-800">
                    <td className="py-1">{it.name}</td><td className="py-1 text-right tabular-nums">{it.amount}</td>
                    <td className="py-1 pl-3"><div className="flex flex-wrap gap-1">{people.map((p) => (
                      <label key={p} className={`${small} relative cursor-pointer ${who[i]?.includes(p) ? 'border-lumen-500 bg-lumen-50 dark:bg-lumen-700/20' : 'opacity-60'}`}>
                        <input type="checkbox" className="sr-only" aria-label={`${p} had ${it.name}`} checked={Boolean(who[i]?.includes(p))} onChange={() => toggle(i, p)} />{p.split(' ')[0]}
                      </label>
                    ))}</div></td>
                  </tr>
                ))}</tbody></table>
              <p className="text-xs text-stone-500">Tax & charges ₹{bill.tax}{bill.discount ? ` · discount ₹${bill.discount}` : ''} — shared in proportion to what each person had. Bill total ₹{bill.total}.</p>
              <label className="block text-xs">Who paid?
                <select aria-label="Who paid" value={paidBy} onChange={(e) => setPaidBy(e.target.value)} className={input}>{people.map((p) => <option key={p}>{p}</option>)}</select>
              </label>
              {split && (
                <ul aria-label="Shares" className="rounded-lg bg-stone-50 p-2 dark:bg-stone-950">{split.shares.map((x) => (
                  <li key={x.person} className="flex justify-between"><span>{x.person}</span><span className="tabular-nums">₹{x.amount.toLocaleString(numLocale())}{x.owes ? ` → owes ${split.paidBy.split(' ')[0]} ₹${x.owes.toLocaleString(numLocale())}` : ' (paid)'}</span></li>
                ))}</ul>
              )}
              <div className="flex gap-2"><Button onClick={() => calc(true)} disabled={!split || state === 'posting'}>Post to the room</Button><Button variant="ghost" onClick={() => { setBill(null); setSplit(null); }}>Start again</Button></div>
            </>
          )}
          {state && !['reading', 'calculating', 'posting'].includes(state) && <p role="alert" className="text-red-600">{state}</p>}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// The bar under a room's messages.

export function RoomBar({ chat, me, people, anonymous, setAnonymous, roomLang, setRoomLang, languages, onTodos, onGames, onBill, onNotice, onError }) {
  const { feature } = useSite();
  const [catchUp, setCatchUp] = useState(null);
  const [busy, setBusy] = useState('');
  const run = (name, fn) => async () => { setBusy(name); onError(''); try { await fn(); } catch (err) { onError(err.message); } setBusy(''); };
  const s = chat.room.settings ?? {};
  return (
    <div aria-label="Room tools" className="mx-auto mb-1 w-full max-w-3xl px-4">
      {catchUp && (
        <div role="region" aria-label="Catch-up" className="mb-2 animate-fade-up rounded-xl border border-info/25 bg-info/[0.06] p-4 text-sm">
          <div className="mb-2 flex items-center gap-2"><Compass aria-hidden className="h-4 w-4 text-info" /><b>While you were away</b><span className="tabular text-xs text-ink-3">{catchUp.count} messages · only you see this</span>
            <button type="button" aria-label="Close catch-up" onClick={() => setCatchUp(null)} className="ml-auto grid h-7 w-7 place-items-center rounded-md text-ink-3 hover:bg-surface-2 hover:text-ink"><X aria-hidden className="h-4 w-4" /></button></div>
          {catchUp.summary ? <Markdown text={catchUp.summary} /> : <p>Nothing new since your last message.</p>}
        </div>
      )}
      <div className="scrollbar-none -mx-4 flex items-center gap-1.5 overflow-x-auto px-4 pb-1 text-xs [mask-image:linear-gradient(to_right,black_calc(100%-2rem),transparent)]">
        <span className="mr-1 inline-flex shrink-0 items-center gap-1 text-ink-3" title="Room rules"><Bot aria-hidden className={ic} />{AI_MODE_TEXT[s.aiMode ?? 'always']}</span>
        {feature('catch_up') && <button type="button" className={small} disabled={busy === 'catch'} onClick={run('catch', async () => setCatchUp(await api(`/api/chats/${chat.id}/room/catch-up`, { method: 'POST' })))}><Compass aria-hidden className={ic} />{busy === 'catch' ? 'Catching up…' : 'Catch me up'}</button>}
        {feature('decision_helper') && <button type="button" className={small} disabled={busy === 'decide'} onClick={run('decide', async () => {
          const q = window.prompt('What are you deciding? (leave empty and Lumen will find it in the chat)') ?? null;
          if (q === null) return;
          await api(`/api/chats/${chat.id}/room/decide`, { method: 'POST', body: q.trim() ? { question: q.trim() } : {} });
        })}><Vote aria-hidden className={ic} />{busy === 'decide' ? 'Thinking…' : 'Help us decide'}</button>}
        {feature('room_todos') && <button type="button" className={small} onClick={onTodos}><CheckSquare aria-hidden className={ic} />To-dos</button>}
        {feature('bill_splitter') && <button type="button" className={small} onClick={onBill}><Wallet aria-hidden className={ic} />Split a bill</button>}
        {feature('games') && onGames && <button type="button" className={small} onClick={onGames}><Gamepad2 aria-hidden className={ic} />Games</button>}
        {feature('room_recap') && chat.isOwner && <button type="button" className={small} disabled={busy === 'recap'} onClick={run('recap', async () => { await api(`/api/chats/${chat.id}/room/recap`, { method: 'POST' }); onNotice('Recap posted.'); })}><Moon aria-hidden className={ic} />{busy === 'recap' ? 'Writing…' : 'Recap today'}</button>}
        {feature('anonymous_questions') && s.allowAnonymous && (
          <label className={`${small} cursor-pointer ${anonymous ? '!border-lumen-500 bg-lumen-500/10 !text-ink' : ''}`}><input type="checkbox" aria-label="Ask anonymously" checked={anonymous} onChange={(e) => setAnonymous(e.target.checked)} className="h-3.5 w-3.5 accent-lumen-500" /><Hidden aria-hidden className={ic} />Ask anonymously</label>
        )}
        {feature('room_translation') && feature('translate') && languages.length > 0 && (
          <select aria-label="Read the room in" value={roomLang} onChange={(e) => setRoomLang(e.target.value)} className="ml-auto h-8 shrink-0 rounded-full border border-line bg-surface-2 pl-3 pr-7 text-xs text-ink-2">
            <option value="">Read as written</option>
            {languages.filter((l) => l.code !== 'auto').map((l) => <option key={l.code} value={l.code}>Read in {l.name}</option>)}
          </select>
        )}
      </div>
    </div>
  );
}

// Someone else's message, read in my language (the server caches each translation).
export function RoomTranslated({ chatId, messageId, language, updatedKey }) {
  const [text, setText] = useState(null);
  useEffect(() => {
    let live = true;
    setText(null);
    api(`/api/chats/${chatId}/messages/${messageId}/translate`, { method: 'POST', body: { language } })
      .then((r) => { if (live) setText(r.translation.text); }).catch(() => { if (live) setText(''); });
    return () => { live = false; };
  }, [chatId, messageId, language, updatedKey]);
  if (text === '') return null;
  return (
    <div aria-label="Translation" className="mt-1 rounded-lg border-l-2 border-lumen-400 bg-lumen-50/60 px-2 py-1 text-sm dark:bg-lumen-700/10">
      {text === null ? <span className="animate-pulse text-xs text-stone-500">Translating…</span> : <Markdown text={text} />}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Story builder in a room: everyone votes; anyone can continue with the winner.

const STORY_POLL = 20;
export function StoryVote({ chatId, messageId, items, onChoice }) {
  const [poll, setPoll] = useState(null);
  const url = `/api/chats/${chatId}/messages/${messageId}/polls/${STORY_POLL}`;
  useEffect(() => {
    api(url).then((r) => setPoll(r.poll)).catch(() => {});
    const s = getSocket();
    const on = (p) => { if (p.chatId === chatId && p.poll.messageId === messageId && p.poll.index === STORY_POLL) setPoll((old) => ({ ...p.poll, mine: old?.mine ?? -1 })); };
    s.on('poll:updated', on);
    return () => s.off('poll:updated', on);
  }, [chatId, messageId, url]);
  const winner = useMemo(() => {
    if (!poll?.total) return -1;
    return poll.options.reduce((best, o, i) => (o.votes > poll.options[best].votes ? i : best), 0);
  }, [poll]);
  async function vote(i) { try { setPoll((await api(`${url}/vote`, { method: 'POST', body: { option: i } })).poll); } catch { /* ignore */ } }
  return (
    <div role="group" aria-label="Vote: what happens next?" className="not-prose my-3 space-y-1.5">
      <p className="text-xs font-medium text-stone-500">Vote: what happens next?</p>
      {items.map((c, i) => (
        <button key={c} type="button" onClick={() => vote(i)} aria-pressed={poll?.mine === i}
          className={`flex w-full items-center rounded-xl border px-3 py-2 text-left text-sm ${poll?.mine === i ? 'border-lumen-500 bg-lumen-100 dark:bg-lumen-700/30' : 'border-lumen-300 bg-lumen-50 dark:border-lumen-700 dark:bg-lumen-700/10'}`}>
          <span className="mr-1 font-semibold">{i + 1}.</span><span className="flex-1">{c}</span>
          <span className="text-xs tabular-nums text-stone-500">{poll?.options[i]?.votes ?? 0} vote{poll?.options[i]?.votes === 1 ? '' : 's'}</span>
        </button>
      ))}
      {onChoice && winner >= 0 && <Button className="mt-1" onClick={() => onChoice(items[winner])}><Play aria-hidden className="mr-1 h-3.5 w-3.5" />Continue with “{items[winner]}”</Button>}
    </div>
  );
}
