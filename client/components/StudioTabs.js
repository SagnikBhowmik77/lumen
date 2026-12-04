'use client';
import { clockOpts, dateLocale } from '@/lib/format';
import { X as XClose } from 'lucide-react';
// Phase S: the studio tabs — Live (camera / screen / voice), Recorder, Podcast, Video, Pictures.
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { api } from '@/lib/api';
import { imageUrl } from '@/lib/images';
import { Markdown } from '@/lib/markdown';
import { Button } from '@/components/ui';

export const card = 'rounded-xl border border-line bg-surface-2 p-4';
const input = 'w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm dark:border-stone-700 dark:bg-stone-950';
const select = input.replace('w-full ', '');
const empty = 'rounded-xl border border-dashed border-stone-300 p-6 text-center text-sm text-stone-500 dark:border-stone-700';
const small = 'text-xs text-stone-500';
const linkBtn = 'text-sm text-lumen-700 underline disabled:opacity-50 dark:text-lumen-300';
const LANGS = [['en', 'English'], ['bn', 'বাংলা'], ['hi', 'हिन्दी']];
const when = (d) => new Date(d).toLocaleString(dateLocale(), clockOpts({ day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }));
const mmss = (s) => `${Math.floor(s / 3600) ? `${Math.floor(s / 3600)}:` : ''}${String(Math.floor((s % 3600) / 60)).padStart(Math.floor(s / 3600) ? 2 : 1, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const BUSY = ['processing', 'writing', 'speaking'];
const STATUS = { processing: '⏳ Working on it…', writing: '✍️ Writing the script…', speaking: '🗣 Recording the voices…', done: '✅ Ready', failed: '❌ Failed' };

// Keeps a list fresh while any item in it is still being made.
function useStudioList(path, key) {
  const [list, setList] = useState(null);
  const [msg, setMsg] = useState('');
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  const load = useCallback(() => api(path).then((r) => { if (live.current) setList(r[key]); return r[key]; }).catch((e) => setMsg(e.message)), [path, key]);
  useEffect(() => { load(); }, [load]);
  const waiting = list?.some((x) => BUSY.includes(x.status));
  useEffect(() => {
    if (!waiting) return undefined;
    const t = setInterval(load, 2500);
    return () => clearInterval(t);
  }, [waiting, load]);
  return { list, setList, load, msg, setMsg };
}

export function UsageNote({ status, what, label }) {
  if (!status) return null;
  return <p className={small}>{status.usedToday[what]} of {status.perDay[what]} {label} used today.</p>;
}

// ---------------------------------------------------------------------------------------------
// Live

const VOICES = ['Kore', 'Puck', 'Aoede', 'Charon', 'Fenrir', 'Leda', 'Orus', 'Zephyr'];

export function LiveTab({ status, refresh }) {
  const [mode, setMode] = useState('camera');
  const [language, setLanguage] = useState('en');
  const [voice, setVoice] = useState('Kore');
  const [state, setState] = useState('idle'); // idle | starting | live | ending
  const [statusText, setStatusText] = useState('');
  const [lines, setLines] = useState([]);
  const [partial, setPartial] = useState({ user: '', assistant: '' });
  const [level, setLevel] = useState(0);
  const [muted, setMuted] = useState(false);
  const [save, setSave] = useState(true);
  const [typed, setTyped] = useState('');
  const [left, setLeft] = useState(0);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [history, setHistory] = useState([]);
  const conv = useRef(null);
  const session = useRef(null);
  const videoRef = useRef(null);
  const saveRef = useRef(save);
  saveRef.current = save;

  useEffect(() => { api('/api/studio/live').then((r) => setHistory(r.sessions)).catch(() => {}); }, []);

  const finish = useCallback(async (reason, said) => {
    if (!session.current) return;
    const id = session.current.id;
    session.current = null;
    setState('ending');
    try {
      const r = await api(`/api/studio/live/${id}/finish`, { method: 'POST', body: { transcript: said, save: saveRef.current } });
      setResult({ ...r.session, reason });
      setHistory((h) => [r.session, ...h.filter((x) => x.id !== id)]);
    } catch (err) { setError(err.message); }
    setState('idle');
    refresh?.();
  }, [refresh]);

  useEffect(() => () => { conv.current?.stop('Left the page'); }, []);
  useEffect(() => {
    if (state !== 'live' || !session.current) return undefined;
    const t = setInterval(() => {
      const ms = new Date(session.current?.expiresAt ?? 0) - Date.now();
      setLeft(Math.max(0, Math.round(ms / 1000)));
      if (ms <= 0) conv.current?.stop('Time is up');
    }, 1000);
    return () => clearInterval(t);
  }, [state]);

  async function start() {
    setError(''); setResult(null); setLines([]); setPartial({ user: '', assistant: '' });
    if (!navigator.mediaDevices?.getUserMedia) { setError('This browser cannot use the microphone here.'); return; }
    setState('starting');
    try {
      const { LiveConversation } = await import('@/lib/live');
      const started = await api('/api/studio/live', { method: 'POST', body: { mode, language, voice } });
      session.current = started;
      conv.current = new LiveConversation({
        token: started.token, model: started.model,
        onStatus: setStatusText, onLines: setLines, onPartial: setPartial, onLevel: setLevel,
        onEnd: (reason, said) => { finish(reason, said); },
      });
      await conv.current.start({ video: mode === 'voice' ? null : mode, videoEl: videoRef.current });
      setState('live');
      refresh?.();
    } catch (err) {
      conv.current?.stop('Could not start');
      conv.current = null;
      setError(err?.name === 'NotAllowedError' ? 'Camera or microphone access was blocked. Allow it in the browser and try again.' : err.message);
      if (session.current) await finish('Could not start', []);
      setState('idle');
    }
  }

  const liveNow = state === 'live';
  return (
    <div aria-label="Live" className="space-y-3">
      <section className={`${card} space-y-3`}>
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label="What to share" className="flex gap-1">
            {[['camera', '📷 Camera'], ['screen', '🖥 Screen'], ['voice', '🎙 Voice only']].map(([m, label]) => (
              <button key={m} type="button" aria-pressed={mode === m} disabled={state !== 'idle'} onClick={() => setMode(m)}
                className={`rounded-full border px-3 py-1 text-sm ${mode === m ? 'border-lumen-500 bg-lumen-50 font-medium text-lumen-700 dark:bg-lumen-700/30 dark:text-lumen-100' : 'border-stone-300 dark:border-stone-700'}`}>{label}</button>
            ))}
          </div>
          <select aria-label="Language" value={language} disabled={state !== 'idle'} onChange={(e) => setLanguage(e.target.value)} className={select}>
            {LANGS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
          <select aria-label="Voice" value={voice} disabled={state !== 'idle'} onChange={(e) => setVoice(e.target.value)} className={select}>
            {VOICES.map((v) => <option key={v}>{v}</option>)}
          </select>
        </div>
        <p className={small}>{mode === 'camera' ? 'Point your camera at homework, a device, a label or a form and ask about it.' : mode === 'screen' ? 'Share a window or tab and ask for help with what is on it.' : 'A spoken conversation.'} Answers are spoken. Sessions last up to {status?.liveMinutes ?? 10} minutes and use one message of your daily limit.</p>
        <div className={`relative overflow-hidden rounded-xl bg-stone-900 ${mode === 'voice' ? 'hidden' : 'aspect-video'}`}>
          <video ref={videoRef} playsInline muted aria-label="Your camera or screen" className="h-full w-full object-contain" />
          {!liveNow && <p className="absolute inset-0 grid place-items-center text-sm text-stone-400">{state === 'starting' ? 'Starting…' : 'Preview appears here'}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!liveNow ? (
            <Button onClick={start} disabled={state !== 'idle'}>{state === 'starting' ? 'Starting…' : state === 'ending' ? 'Saving…' : '● Start live'}</Button>
          ) : (
            <>
              <Button onClick={() => conv.current?.stop('Ended')}>■ End</Button>
              <Button variant="outline" aria-pressed={muted} onClick={() => { conv.current?.setMuted(!muted); setMuted(!muted); }}>{muted ? '🔇 Unmute' : '🎙 Mute'}</Button>
              <span aria-label="Microphone level" className="h-2 w-24 overflow-hidden rounded bg-stone-200 dark:bg-stone-800"><span className="block h-full bg-lumen-500 transition-all" style={{ width: `${Math.min(100, Math.round(level * 140))}%` }} /></span>
              <span className={small}>{statusText} · {mmss(left)} left</span>
            </>
          )}
          <label className="ml-auto flex items-center gap-1 text-sm"><input type="checkbox" checked={save} onChange={(e) => setSave(e.target.checked)} />Save the transcript as a chat</label>
        </div>
        {liveNow && (
          <form onSubmit={(e) => { e.preventDefault(); conv.current?.sendText(typed); setTyped(''); }} className="flex gap-2">
            <input aria-label="Type instead" value={typed} onChange={(e) => setTyped(e.target.value)} maxLength={2000} placeholder="Or type a question…" className={`${input} min-w-0 flex-1`} />
            <Button type="submit" variant="outline">Send</Button>
          </form>
        )}
        {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}
        {result && (
          <p role="status" className="text-sm">{result.reason}. {result.lines} line(s) of transcript{result.chatId && <> · <Link className="underline" href={`/?chat=${result.chatId}`}>open the chat</Link></>}</p>
        )}
      </section>
      {(lines.length > 0 || partial.user || partial.assistant) && (
        <section className={card} aria-label="Transcript" aria-live="polite">
          <ol className="space-y-1 text-sm">
            {lines.map((l, i) => <li key={i}><b>{l.role === 'user' ? 'You' : 'Lumen'}:</b> {l.text}</li>)}
            {partial.user && <li className="text-stone-500"><b>You:</b> {partial.user}…</li>}
            {partial.assistant && <li className="text-stone-500"><b>Lumen:</b> {partial.assistant}…</li>}
          </ol>
        </section>
      )}
      {history.length > 0 && (
        <section className={card} aria-label="Earlier live sessions">
          <h2 className="mb-1 font-semibold">Earlier sessions</h2>
          <ul className="space-y-1 text-sm">
            {history.slice(0, 8).map((h) => (
              <li key={h.id}>{{ camera: '📷', screen: '🖥', voice: '🎙' }[h.mode]} {when(h.startedAt)} · {h.minutes ? `${h.minutes} min` : 'open'} · {h.lines} line(s){h.chatId && <> · <Link className="underline" href={`/?chat=${h.chatId}`}>chat</Link></>}</li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Recorder

function bestAudioType() {
  if (typeof MediaRecorder === 'undefined') return null;
  return ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/webm', 'audio/mp4'].find((t) => MediaRecorder.isTypeSupported(t)) ?? '';
}

export function RecorderTab({ status, refresh, open }) {
  const { list, setList, msg, setMsg } = useStudioList('/api/studio/recordings', 'recordings');
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState('lecture');
  const [rec, setRec] = useState(null); // { recorder, started }
  const [secs, setSecs] = useState(0);
  const [busy, setBusy] = useState(false);
  const [openId, setOpenId] = useState(open ?? null);
  const [detail, setDetail] = useState(null);
  const filePick = useRef(null);
  const maxMb = status?.limits.recordingMb ?? 25;
  const openStatus = list?.find((r) => r.id === openId)?.status;

  useEffect(() => {
    if (!rec) return undefined;
    const t = setInterval(() => setSecs(Math.round((Date.now() - rec.started) / 1000)), 500);
    return () => clearInterval(t);
  }, [rec]);
  useEffect(() => {
    if (!openId) { setDetail(null); return; }
    api(`/api/studio/recordings/${openId}`).then((r) => setDetail(r.recording)).catch((e) => setMsg(e.message));
  }, [openId, openStatus, setMsg]);

  async function send(blob, name, seconds) {
    if (blob.size > maxMb * 1048576) { setMsg(`That recording is over ${maxMb} MB. Record a shorter part.`); return; }
    setBusy(true); setMsg('');
    try {
      const form = new FormData();
      form.append('file', blob, name);
      form.append('title', title);
      form.append('kind', kind);
      form.append('seconds', String(Math.round(seconds)));
      const r = await api('/api/studio/recordings', { method: 'POST', form });
      setList((l) => [r.recording, ...(l ?? [])]);
      setOpenId(r.recording.id);
      setTitle('');
      refresh?.();
    } catch (err) { setMsg(err.message); } finally { setBusy(false); }
  }
  async function startRec() {
    setMsg('');
    const type = bestAudioType();
    if (type === null) { setMsg('This browser cannot record audio. Upload a recording instead.'); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      const recorder = new MediaRecorder(stream, { ...(type && { mimeType: type }), audioBitsPerSecond: 32000 });
      const chunks = [];
      recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
      const started = Date.now();
      recorder.onstop = () => {
        stream.getTracks().forEach((tr) => tr.stop());
        const blob = new Blob(chunks, { type: (recorder.mimeType || type || 'audio/webm').split(';')[0] });
        send(blob, `recording.${blob.type.includes('ogg') ? 'ogg' : blob.type.includes('mp4') ? 'm4a' : 'webm'}`, (Date.now() - started) / 1000);
      };
      recorder.start(5000);
      setRec({ recorder, started });
      setSecs(0);
    } catch (err) { setMsg(err?.name === 'NotAllowedError' ? 'Microphone access was blocked.' : err.message); }
  }
  function stopRec() { rec?.recorder.stop(); setRec(null); }
  async function remove(id) {
    if (!window.confirm('Delete this recording\'s notes?')) return;
    try { await api(`/api/studio/recordings/${id}`, { method: 'DELETE' }); setList((l) => l.filter((x) => x.id !== id)); if (openId === id) setOpenId(null); } catch (err) { setMsg(err.message); }
  }
  async function toChat(id) {
    try { const r = await api(`/api/studio/recordings/${id}/chat`, { method: 'POST' }); setDetail((d) => ({ ...d, chatId: r.chatId })); setList((l) => l.map((x) => (x.id === id ? { ...x, chatId: r.chatId } : x))); } catch (err) { setMsg(err.message); }
  }

  return (
    <div aria-label="Recorder" className="space-y-3">
      <section className={`${card} space-y-2`}>
        <h2 className="font-semibold">🎙 Record a lecture or meeting</h2>
        <div className="flex flex-wrap gap-2">
          <input aria-label="Recording title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={118} placeholder="Title (optional)" className={`${input} min-w-0 flex-1`} />
          <select aria-label="Kind" value={kind} onChange={(e) => setKind(e.target.value)} className={select}>
            <option value="lecture">Lecture / class</option><option value="meeting">Meeting</option><option value="other">Other</option>
          </select>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {rec ? <Button onClick={stopRec}>■ Stop and make notes ({mmss(secs)})</Button> : <Button onClick={startRec} disabled={busy}>● Record</Button>}
          <input ref={filePick} type="file" accept="audio/*,video/webm" className="hidden" aria-label="Choose a recording"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) send(f, f.name, 0); e.target.value = ''; }} />
          <Button variant="outline" disabled={busy || Boolean(rec)} onClick={() => filePick.current?.click()}>⬆ Upload a recording</Button>
          {busy && <span className={small}>Uploading…</span>}
        </div>
        <p className={small}>You get a word-for-word transcript (in the language spoken), a summary and the action items. The audio itself is not kept. Up to {maxMb} MB (about 90 minutes recorded here).</p>
        <UsageNote status={status} what="recordings" label="recordings" />
      </section>
      {msg && <p role="status" className="text-sm">{msg}</p>}
      {detail && (
        <section className={`${card} space-y-2`} aria-label="Recording notes">
          <div className="flex items-center gap-2">
            <h2 className="min-w-0 flex-1 font-semibold">{detail.title}</h2>
            {detail.status === 'done' && (detail.chatId ? <Link className={linkBtn} href={`/?chat=${detail.chatId}`}>Open the chat</Link> : <Button variant="outline" onClick={() => toChat(detail.id)}>💬 Ask about it in a chat</Button>)}
            <button type="button" className="px-1 text-stone-500" aria-label="Close notes" onClick={() => setOpenId(null)}><XClose aria-hidden className="h-4 w-4" /></button>
          </div>
          <p className="text-sm">{STATUS[detail.status]}{detail.error && `: ${detail.error}`}</p>
          {detail.summary && <div className="text-sm"><Markdown text={detail.summary} /></div>}
          {detail.actionItems?.length > 0 && (
            <div><h3 className="text-sm font-semibold">Action items</h3>
              <ul className="list-disc pl-5 text-sm">{detail.actionItems.map((a, i) => <li key={i}>{a.text}{(a.who || a.when) && <span className={small}> · {[a.who, a.when].filter(Boolean).join(' · ')}</span>}</li>)}</ul>
            </div>
          )}
          {detail.transcript && <details><summary className="cursor-pointer text-sm font-semibold">Transcript</summary><pre className="mt-1 max-h-96 overflow-auto whitespace-pre-wrap text-xs">{detail.transcript}</pre></details>}
        </section>
      )}
      {list === null ? <p className={small}>Loading…</p> : list.length === 0 ? <p className={empty}>No recordings yet.</p> : (
        <ul className="space-y-2">
          {list.map((r) => (
            <li key={r.id} className={`${card} flex items-center gap-2`} aria-label={r.title}>
              <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setOpenId(r.id)}>
                <p className="truncate font-medium">{r.title}</p>
                <p className={small}>{STATUS[r.status]} · {when(r.createdAt)}{r.seconds ? ` · ${mmss(r.seconds)}` : ''}{r.actionItems?.length ? ` · ${r.actionItems.length} action item(s)` : ''}</p>
              </button>
              <button type="button" className="text-sm text-red-600 underline" onClick={() => remove(r.id)} aria-label={`Delete ${r.title}`}>Delete</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Podcast

export function PodcastTab({ status, refresh, open }) {
  const { list, setList, msg, setMsg } = useStudioList('/api/studio/podcasts', 'podcasts');
  const [from, setFrom] = useState('document');
  const [docs, setDocs] = useState([]);
  const [chats, setChats] = useState([]);
  const [pick, setPick] = useState('');
  const [text, setText] = useState('');
  const [language, setLanguage] = useState('en');
  const [minutes, setMinutes] = useState(3);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api('/api/documents').then((r) => setDocs(r.documents.filter((d) => d.status === 'ready'))).catch(() => {});
    api('/api/chats').then((r) => setChats(r.chats)).catch(() => {});
  }, []);

  async function make(e) {
    e.preventDefault();
    setBusy(true); setMsg('');
    try {
      const body = { language, minutes, ...(from === 'document' ? { documentId: pick } : from === 'chat' ? { chatId: pick } : { text }) };
      const r = await api('/api/studio/podcasts', { method: 'POST', body });
      setList((l) => [r.podcast, ...(l ?? [])]);
      refresh?.();
    } catch (err) { setMsg(err.message); } finally { setBusy(false); }
  }
  async function remove(id) {
    if (!window.confirm('Delete this episode?')) return;
    try { await api(`/api/studio/podcasts/${id}`, { method: 'DELETE' }); setList((l) => l.filter((x) => x.id !== id)); } catch (err) { setMsg(err.message); }
  }

  return (
    <div aria-label="Podcast" className="space-y-3">
      <form onSubmit={make} className={`${card} space-y-2`}>
        <h2 className="font-semibold">🎧 Turn a PDF or chat into a two-voice podcast</h2>
        <div className="flex flex-wrap gap-2">
          <select aria-label="Make it from" value={from} onChange={(e) => { setFrom(e.target.value); setPick(''); }} className={select}>
            <option value="document">A file (PDF, notes…)</option><option value="chat">A chat</option><option value="text">Pasted text</option>
          </select>
          {from === 'document' && (
            <select aria-label="File" required value={pick} onChange={(e) => setPick(e.target.value)} className={`${select} min-w-0 flex-1`}>
              <option value="">{docs.length ? 'Pick a file…' : 'Upload a PDF in a chat first'}</option>{docs.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          )}
          {from === 'chat' && (
            <select aria-label="Chat" required value={pick} onChange={(e) => setPick(e.target.value)} className={`${select} min-w-0 flex-1`}>
              <option value="">Pick a chat…</option>{chats.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
            </select>
          )}
        </div>
        {from === 'text' && <textarea aria-label="Text for the podcast" required rows={4} maxLength={30000} value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste notes or an article" className={input} />}
        <div className="flex flex-wrap items-center gap-2">
          <select aria-label="Podcast language" value={language} onChange={(e) => setLanguage(e.target.value)} className={select}>{LANGS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
          <label className="text-sm">Length <select aria-label="Length in minutes" value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} className={select}>{[2, 3, 4, 5].map((m) => <option key={m} value={m}>{m} min</option>)}</select></label>
          <Button type="submit" disabled={busy}>{busy ? 'Starting…' : 'Make the episode'}</Button>
        </div>
        <p className={small}>Riya asks, Arjun explains — only from your material. Takes a minute or two; you get a notification.</p>
        <UsageNote status={status} what="podcasts" label="episodes" />
      </form>
      {msg && <p role="status" className="text-sm">{msg}</p>}
      {list === null ? <p className={small}>Loading…</p> : list.length === 0 ? <p className={empty}>No episodes yet.</p> : (
        <ul className="space-y-2">
          {list.map((p) => (
            <li key={p.id} className={`${card} space-y-2 ${open === p.id ? 'ring-2 ring-lumen-400' : ''}`} aria-label={p.title}>
              <div className="flex items-center gap-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{p.title}</p>
                  <p className={small}>{STATUS[p.status]}{p.error && `: ${p.error}`} · from {p.source.name || p.source.kind} · {LANGS.find(([v]) => v === p.language)?.[1]}{p.seconds ? ` · ${mmss(p.seconds)}` : ''}</p>
                </div>
                {p.audioUrl && <a className={linkBtn} href={imageUrl(p.audioUrl)} download={`${p.title}.wav`}>Download</a>}
                <button type="button" className="text-sm text-red-600 underline" onClick={() => remove(p.id)} aria-label={`Delete ${p.title}`}>Delete</button>
              </div>
              {p.audioUrl && <audio controls preload="none" src={imageUrl(p.audioUrl)} aria-label={`Play ${p.title}`} className="w-full" />}
              {p.script?.length > 0 && (
                <details><summary className="cursor-pointer text-sm">Script ({p.script.length} lines)</summary>
                  <ol className="mt-1 space-y-1 text-sm">{p.script.map((l, i) => <li key={i}><b>{l.speaker}:</b> {l.text}</li>)}</ol>
                </details>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Video

const ytId = (url) => /(?:v=|youtu\.be\/|shorts\/|live\/)([\w-]{11})/.exec(url ?? '')?.[1];

export function VideoTab({ status, refresh, open }) {
  const { list, setList, msg, setMsg } = useStudioList('/api/studio/videos', 'videos');
  const [url, setUrl] = useState('');
  const [language, setLanguage] = useState('en');
  const [busy, setBusy] = useState(false);
  const [openId, setOpenId] = useState(open ?? null);
  const [at, setAt] = useState(0);
  const filePick = useRef(null);
  const v = list?.find((x) => x.id === openId);

  async function submit(opts) {
    setBusy(true); setMsg('');
    try {
      const r = await api('/api/studio/videos', { method: 'POST', ...opts });
      setList((l) => [r.video, ...(l ?? [])]);
      setOpenId(r.video.id);
      setUrl('');
      refresh?.();
    } catch (err) { setMsg(err.message); } finally { setBusy(false); }
  }
  function uploadFile(f) {
    const form = new FormData();
    form.append('file', f, f.name);
    form.append('language', language);
    submit({ form });
  }
  async function toChat(id) {
    try { const r = await api(`/api/studio/videos/${id}/chat`, { method: 'POST' }); setList((l) => l.map((x) => (x.id === id ? { ...x, chatId: r.chatId } : x))); } catch (err) { setMsg(err.message); }
  }
  async function remove(id) {
    if (!window.confirm('Delete this summary?')) return;
    try { await api(`/api/studio/videos/${id}`, { method: 'DELETE' }); setList((l) => l.filter((x) => x.id !== id)); if (openId === id) setOpenId(null); } catch (err) { setMsg(err.message); }
  }

  return (
    <div aria-label="Video" className="space-y-3">
      <form onSubmit={(e) => { e.preventDefault(); submit({ body: { url, language } }); }} className={`${card} space-y-2`}>
        <h2 className="font-semibold">🎬 Summarise a video, with timestamps</h2>
        <div className="flex flex-wrap gap-2">
          <input aria-label="YouTube link" type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://www.youtube.com/watch?v=…" className={`${input} min-w-0 flex-1`} />
          <select aria-label="Summary language" value={language} onChange={(e) => setLanguage(e.target.value)} className={select}>{LANGS.map(([v2, l]) => <option key={v2} value={v2}>{l}</option>)}</select>
          <Button type="submit" disabled={busy || !url}>Summarise</Button>
        </div>
        <div className="flex items-center gap-2">
          <input ref={filePick} type="file" accept="video/mp4,video/webm,video/quicktime" className="hidden" aria-label="Choose a video" onChange={(e) => { const f = e.target.files?.[0]; if (f) uploadFile(f); e.target.value = ''; }} />
          <Button type="button" variant="outline" disabled={busy} onClick={() => filePick.current?.click()}>⬆ Or upload a video (up to {status?.limits.videoMb ?? 50} MB)</Button>
          {busy && <span className={small}>Sending…</span>}
        </div>
        <UsageNote status={status} what="videos" label="videos" />
      </form>
      {msg && <p role="status" className="text-sm">{msg}</p>}
      {v && (
        <section className={`${card} space-y-2`} aria-label="Video summary">
          <div className="flex items-center gap-2">
            <h2 className="min-w-0 flex-1 font-semibold">{v.title}</h2>
            {v.status === 'done' && (v.chatId ? <Link className={linkBtn} href={`/?chat=${v.chatId}`}>Open the chat</Link> : <Button variant="outline" onClick={() => toChat(v.id)}>💬 Ask about it in a chat</Button>)}
            <button type="button" className="px-1 text-stone-500" aria-label="Close summary" onClick={() => setOpenId(null)}><XClose aria-hidden className="h-4 w-4" /></button>
          </div>
          {v.status !== 'done' && <p className="text-sm">{STATUS[v.status]}{v.error && `: ${v.error}`}</p>}
          {v.source.kind === 'youtube' && ytId(v.source.url) && (
            <div className="aspect-video overflow-hidden rounded-lg">
              <iframe key={at} title={v.title} className="h-full w-full" allow="autoplay; encrypted-media; picture-in-picture" allowFullScreen
                src={`https://www.youtube-nocookie.com/embed/${ytId(v.source.url)}?start=${at}${at ? '&autoplay=1' : ''}`} />
            </div>
          )}
          {v.summary && <div className="text-sm"><Markdown text={v.summary} /></div>}
          {v.chapters.length > 0 && (
            <ol className="space-y-1 text-sm" aria-label="Chapters">
              {v.chapters.map((c, i) => (
                <li key={i}>
                  {v.source.kind === 'youtube' ? <button type="button" className="font-mono text-lumen-700 underline dark:text-lumen-300" onClick={() => setAt(c.at)}>{mmss(c.at)}</button> : <span className="font-mono">{mmss(c.at)}</span>}
                  {' '}<b>{c.title}</b>{c.note && <span className="text-stone-600 dark:text-stone-400"> — {c.note}</span>}
                </li>
              ))}
            </ol>
          )}
        </section>
      )}
      {list === null ? <p className={small}>Loading…</p> : list.length === 0 ? <p className={empty}>No video summaries yet.</p> : (
        <ul className="space-y-2">
          {list.map((x) => (
            <li key={x.id} className={`${card} flex items-center gap-2`} aria-label={x.title}>
              <button type="button" className="min-w-0 flex-1 text-left" onClick={() => { setOpenId(x.id); setAt(0); }}>
                <p className="truncate font-medium">{x.source.kind === 'youtube' ? '▶' : '🎞'} {x.title}</p>
                <p className={small}>{STATUS[x.status]} · {when(x.createdAt)}{x.chapters?.length ? ` · ${x.chapters.length} chapters` : ''}</p>
              </button>
              <button type="button" className="text-sm text-red-600 underline" onClick={() => remove(x.id)} aria-label={`Delete ${x.title}`}>Delete</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Pictures (own Gemini key: make and edit; otherwise free Pollinations: make only)

export function PicturesTab({ status, refresh }) {
  const [list, setList] = useState(null);
  const [prompt, setPrompt] = useState('');
  const [editing, setEditing] = useState([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const available = status?.imagesAvailable;
  const free = status?.imagesSource === 'free'; // Pollinations: new pictures only, no editing
  useEffect(() => { if (available) api('/api/studio/images').then((r) => setList(r.images)).catch((e) => setMsg(e.message)); }, [available]);

  async function make(e) {
    e.preventDefault();
    setBusy(true); setMsg('');
    try {
      const r = await api('/api/studio/images', { method: 'POST', body: { prompt, editIds: editing } });
      setList((l) => [r.image, ...(l ?? [])]);
      setEditing([]);
      refresh?.();
    } catch (err) { setMsg(err.message); } finally { setBusy(false); }
  }
  async function remove(id) {
    if (!window.confirm('Delete this picture?')) return;
    try { await api(`/api/studio/images/${id}`, { method: 'DELETE' }); setList((l) => l.filter((x) => x.id !== id)); } catch (err) { setMsg(err.message); }
  }

  if (status && !available) {
    return (
      <div className={`${card} space-y-2`} aria-label="Pictures">
        <h2 className="font-semibold">🖼 Make and edit pictures</h2>
        <p className="text-sm">Google does not include picture-making in the free Gemini tier, so this needs your own Gemini key with billing switched on in Google AI Studio. Pictures you make are then billed to your own Google account, not shared with anyone.</p>
        <Link href="/?settings=aikey" className={linkBtn}>Add your own key in Settings → AI key</Link>
      </div>
    );
  }
  return (
    <div aria-label="Pictures" className="space-y-3">
      <form onSubmit={make} className={`${card} space-y-2`}>
        <h2 className="font-semibold">🖼 Make a picture{editing.length ? ` (editing ${editing.length})` : ''}</h2>
        <textarea aria-label="Describe the picture" required minLength={3} maxLength={2000} rows={2} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder={editing.length ? 'What to change, e.g. "make it night time"' : 'e.g. A watercolour of a yellow taxi in Kolkata rain'} className={input} />
        <div className="flex items-center gap-2">
          <Button type="submit" disabled={busy}>{busy ? 'Making…' : editing.length ? 'Edit' : 'Make'}</Button>
          {editing.length > 0 && <button type="button" className={linkBtn} onClick={() => setEditing([])}>Start fresh instead</button>}
        </div>
        <p className={small}>{free
          ? <>Made free by <a className="underline" href="https://pollinations.ai/" target="_blank" rel="noopener noreferrer">Pollinations</a> (only your description is sent). To edit or combine pictures, <Link href="/?settings=aikey" className="underline">add your own Gemini key</Link>.</>
          : 'Uses your own Gemini key. Tick pictures below to edit or combine them.'}</p>
        <UsageNote status={status} what="images" label="pictures" />
      </form>
      {msg && <p role="status" className="text-sm">{msg}</p>}
      {list === null ? <p className={small}>Loading…</p> : list.length === 0 ? <p className={empty}>No pictures yet.</p> : (
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {list.map((g) => (
            <li key={g.id} className={`${card} space-y-1 p-2`} aria-label={g.prompt}>
              <img src={imageUrl(g.url)} alt={g.prompt} className="aspect-square w-full rounded-lg object-cover" />
              <p className="line-clamp-2 text-xs">{g.prompt}</p>
              <div className="flex items-center gap-2 text-xs">
                {!free && <label className="flex items-center gap-1"><input type="checkbox" checked={editing.includes(g.uploadId)} disabled={!editing.includes(g.uploadId) && editing.length >= 3}
                  onChange={(e) => setEditing((cur) => (e.target.checked ? [...cur, g.uploadId] : cur.filter((x) => x !== g.uploadId)))} aria-label={`Edit ${g.prompt}`} />Edit</label>}
                <a className="underline" href={imageUrl(g.url)} download>Save</a>
                <button type="button" className="ml-auto text-red-600 underline" onClick={() => remove(g.id)} aria-label={`Delete ${g.prompt}`}>Delete</button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
