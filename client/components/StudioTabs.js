'use client';
import { clockOpts, dateLocale } from '@/lib/format';
// Phase S: the studio tabs — Live (camera / screen / voice), Recorder, Podcast, Video, Pictures.
// Layout (ToolKit): controls on the left, the stage and results on the right. Before anything is
// made, each tab shows a filled stage and clearly labelled examples of what it produces.
import {
  Camera, CircleDot, Clock, Copy, Download, FileText, Film, Headphones, ImageIcon, ListChecks, MessageSquare, Mic, MicOff,
  Monitor, MonitorPlay, Play, RectangleHorizontal, RectangleVertical, RotateCcw, Send, Sparkles, Square, Trash2, Upload, Volume2, Wand2, Webcam, X as XClose,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { api } from '@/lib/api';
import { area } from '@/lib/explore';
import { imageUrl } from '@/lib/images';
import { Markdown } from '@/lib/markdown';
import { Button, cn, IconButton, Modal, Tooltip, useToast } from '@/components/ui';
import {
  ChipToggle, ExampleCard, Examples, field, fieldLabel, muted, Panel, PromptChips, Segmented, SectionHead, ShimmerCard, Stage, StageEmpty,
  StatusPill, Tip, ToolLayout, UsageMeter,
} from '@/components/ToolKit';

export const card = 'rounded-xl border border-line bg-surface-2 p-4';
const LANGS = [['en', 'English'], ['bn', 'বাংলা'], ['hi', 'हिन्दी']];
const when = (d) => new Date(d).toLocaleString(dateLocale(), clockOpts({ day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }));
const mmss = (s) => `${Math.floor(s / 3600) ? `${Math.floor(s / 3600)}:` : ''}${String(Math.floor((s % 3600) / 60)).padStart(Math.floor(s / 3600) ? 2 : 1, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const BUSY = ['processing', 'writing', 'speaking'];
const tips = (tab) => area('studio').tabs[tab];
const gridCards = 'grid gap-4 [grid-template-columns:repeat(auto-fill,minmax(260px,1fr))]';
// Plain text from a Markdown summary, for a short preview on a card.
const plain = (md) => String(md ?? '').replace(/\[\d+:\d\d(?::\d\d)?\]\s*/g, '').replace(/[#*_>`]|^\s*[-•]\s*/gm, '').replace(/\s+/g, ' ').trim();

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

// Kept for other pages that show a studio allowance as a line of text.
export function UsageNote({ status, what, label }) {
  if (!status) return null;
  return <p className="text-xs text-ink-3">{status.usedToday[what]} of {status.perDay[what]} {label} used today.</p>;
}

function Message({ text, alert = false }) {
  if (!text) return null;
  return <p role={alert ? 'alert' : 'status'} className={cn('rounded-xl border px-4 py-3 text-sm', alert ? 'border-danger/30 bg-danger/10 text-danger' : 'border-line bg-surface-2 text-ink-2')}>{text}</p>;
}

const Loading = () => <div className={gridCards}>{[0, 1, 2].map((i) => <ShimmerCard key={i} className="h-28" label="Loading…" />)}</div>;

// ---------------------------------------------------------------------------------------------
// Live

const VOICES = ['Kore', 'Puck', 'Aoede', 'Charon', 'Fenrir', 'Leda', 'Orus', 'Zephyr'];
const MODES = [['camera', 'Camera', Camera], ['screen', 'Screen', Monitor], ['voice', 'Voice only', Mic]];
const MODE_ICON = { camera: Camera, screen: Monitor, voice: Mic };
const LIVE_ASKS = ['Camera on a textbook diagram: “Explain this”', 'Share a tab: “What does this error mean?”', 'Hold up a medicine strip: “What is this for?”', 'Voice only: practise a job interview answer'];

export function LiveTab({ status, refresh }) {
  const [mode, setMode] = useState('camera');
  const [language, setLanguage] = useState('en');
  const [voice, setVoice] = useState('Kore');
  const [state, setState] = useState('idle'); // idle | starting | live | ending
  const [statusText, setStatusText] = useState('');
  const [lines, setLines] = useState([]);
  const [partial, setPartial] = useState({ user: '', assistant: '' });
  const [level, setLevel] = useState(0);
  const [micOff, setMicOff] = useState(false);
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
  const idle = state === 'idle';
  const ModeIcon = MODE_ICON[mode];
  const hint = mode === 'camera' ? 'Point your camera at homework, a device, a label or a form and ask about it.' : mode === 'screen' ? 'Share a window or tab and ask for help with what is on it.' : 'A spoken conversation.';
  const controls = (
    <>
      <Panel title="Live session" Icon={Webcam}>
        <div className="space-y-4">
          <div>
            <p className={fieldLabel}>What to share</p>
            <Segmented label="What to share" value={mode} onChange={setMode} options={MODES} disabled={!idle} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className="block"><span className={fieldLabel}>Language</span>
              <select aria-label="Language" value={language} disabled={!idle} onChange={(e) => setLanguage(e.target.value)} className={field}>{LANGS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
            </label>
            <label className="block"><span className={fieldLabel}>Voice</span>
              <select aria-label="Voice" value={voice} disabled={!idle} onChange={(e) => setVoice(e.target.value)} className={field}>{VOICES.map((v) => <option key={v}>{v}</option>)}</select>
            </label>
          </div>
          <label className="flex items-center gap-2 text-sm text-ink-2"><input type="checkbox" checked={save} onChange={(e) => setSave(e.target.checked)} className="h-4 w-4 accent-lumen-500" />Save the transcript as a chat</label>
          {!liveNow ? (
            <Button size="lg" className="w-full" onClick={start} disabled={!idle} loading={state === 'starting' || state === 'ending'}>
              {state === 'starting' ? 'Starting…' : state === 'ending' ? 'Saving…' : <><CircleDot aria-hidden className="h-4 w-4" />Start live</>}
            </Button>
          ) : (
            <Button size="lg" variant="danger" className="w-full" onClick={() => conv.current?.stop('Ended')}><Square aria-hidden className="h-4 w-4" />End</Button>
          )}
          <p className={muted}>{hint} Answers are spoken. Sessions last up to {status?.liveMinutes ?? 10} minutes and use one message of your daily limit.</p>
        </div>
      </Panel>
      <Panel title="Things to ask" Icon={Sparkles}>
        <ul className="space-y-2 text-sm text-ink-2">{LIVE_ASKS.map((a) => <li key={a} className="flex gap-2"><span aria-hidden className="mt-2 h-1 w-1 shrink-0 rounded-full bg-lumen-500" />{a}</li>)}</ul>
      </Panel>
      <Tip>{tips('live').note}</Tip>
    </>
  );

  return (
    <div aria-label="Live">
      <ToolLayout controls={controls}>
        <div className="space-y-3">
          <Stage className={cn('relative mx-auto w-full', mode === 'voice' ? 'flex min-h-[24rem] items-center justify-center' : 'aspect-video max-w-[min(100%,calc((100dvh_-_17rem)*16/9))]')}>
            <video ref={videoRef} playsInline muted aria-label="Your camera or screen" className={cn('absolute inset-0 h-full w-full bg-stone-950 object-contain', (mode === 'voice' || !liveNow) && 'invisible')} />
            {mode !== 'voice' && !liveNow && (
              <div className="absolute inset-0 grid place-items-center p-6">
                {/* A viewfinder frame, so the empty preview reads as "your camera goes here". */}
                {['left-5 top-5 border-l-2 border-t-2 rounded-tl-xl', 'right-5 top-5 border-r-2 border-t-2 rounded-tr-xl', 'bottom-5 left-5 border-b-2 border-l-2 rounded-bl-xl', 'bottom-5 right-5 border-b-2 border-r-2 rounded-br-xl'].map((c) => (
                  <span key={c} aria-hidden className={cn('absolute h-10 w-10 border-lumen-500/50', c)} />
                ))}
                <div className="text-center">
                  <span aria-hidden className="stage-orb mx-auto"><ModeIcon className="h-8 w-8" /></span>
                  <h2 className="mt-5 text-lg font-semibold text-ink sm:text-xl">{state === 'starting' ? 'Starting…' : mode === 'camera' ? 'Your camera shows here' : 'The screen you share shows here'}</h2>
                  <p className="mx-auto mt-1.5 max-w-sm text-sm text-ink-2">{hint}</p>
                  <Button variant="secondary" className="mt-5" onClick={start} disabled={!idle}>{mode === 'camera' ? <><Camera aria-hidden className="h-4 w-4" />Start camera</> : <><Monitor aria-hidden className="h-4 w-4" />Share a screen</>}</Button>
                </div>
              </div>
            )}
            {mode === 'voice' && (
              <div className="text-center">
                <span aria-hidden className="relative mx-auto grid h-32 w-32 place-items-center">
                  <span className="absolute inset-0 rounded-full bg-lumen-500/15 transition-transform duration-fast ease-out" style={{ transform: `scale(${liveNow ? 1 + Math.min(0.5, level * 0.9) : 1})` }} />
                  <span className="stage-orb relative h-20 w-20 rounded-full"><Mic className="h-9 w-9" /></span>
                </span>
                <h2 className="mt-5 text-lg font-semibold text-ink">{liveNow ? 'Talking with Lumen' : 'Just talk'}</h2>
                <p className="mx-auto mt-1.5 max-w-sm text-sm text-ink-2">{liveNow ? 'Speak naturally; you can interrupt at any time.' : 'Start a voice-only session and talk the way you would on a call.'}</p>
              </div>
            )}
            {liveNow && (
              <span className="absolute left-4 top-4 inline-flex items-center gap-1.5 rounded-full bg-stone-950/75 px-2.5 py-1 text-xs font-semibold text-white">
                <span aria-hidden className="h-2 w-2 animate-pulse rounded-full bg-red-500" />LIVE
              </span>
            )}
          </Stage>
          {liveNow && (
            <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-surface-2 p-3">
              <Button variant="secondary" aria-pressed={micOff} onClick={() => { conv.current?.setMuted(!micOff); setMicOff(!micOff); }}>
                {micOff ? <><MicOff aria-hidden className="h-4 w-4" />Unmute</> : <><Mic aria-hidden className="h-4 w-4" />Mute</>}
              </Button>
              <span aria-label="Microphone level" className="h-2 w-28 overflow-hidden rounded-full bg-ink/10"><span className="block h-full rounded-full bg-lumen-500 transition-all" style={{ width: `${Math.min(100, Math.round(level * 140))}%` }} /></span>
              <span className="text-sm text-ink-2">{statusText} · {mmss(left)} left</span>
            </div>
          )}
          {liveNow && (
            <form onSubmit={(e) => { e.preventDefault(); conv.current?.sendText(typed); setTyped(''); }} className="flex gap-2">
              <input aria-label="Type instead" value={typed} onChange={(e) => setTyped(e.target.value)} maxLength={2000} placeholder="Or type a question…" className={cn(field, 'min-w-0 flex-1')} />
              <Button type="submit" variant="secondary"><Send aria-hidden className="h-4 w-4" />Send</Button>
            </form>
          )}
          <Message text={error} alert />
          {result && (
            <p role="status" className="rounded-xl border border-line bg-surface-2 px-4 py-3 text-sm text-ink-2">{result.reason}. {result.lines} line(s) of transcript{result.chatId && <> · <Link className="font-medium text-lumen-700 underline dark:text-lumen-300" href={`/?chat=${result.chatId}`}>open the chat</Link></>}</p>
          )}
        </div>

        {(lines.length > 0 || partial.user || partial.assistant) && (
          <Panel title="Transcript" Icon={FileText} aria-label="Transcript" aria-live="polite">
            <ol className="space-y-2 text-sm">
              {lines.map((l, i) => <li key={i} className={cn('rounded-xl px-3 py-2', l.role === 'user' ? 'bg-ink/[0.04]' : 'bg-lumen-500/[0.07]')}><b>{l.role === 'user' ? 'You' : 'Lumen'}:</b> {l.text}</li>)}
              {partial.user && <li className="px-3 text-ink-3"><b>You:</b> {partial.user}…</li>}
              {partial.assistant && <li className="px-3 text-ink-3"><b>Lumen:</b> {partial.assistant}…</li>}
            </ol>
          </Panel>
        )}

        {history.length > 0 ? (
          <section aria-label="Earlier live sessions">
            <SectionHead title="Earlier sessions" count={history.length} />
            <ul className={gridCards}>
              {history.slice(0, 12).map((h) => {
                const I = MODE_ICON[h.mode] ?? Mic;
                return (
                  <li key={h.id} className="flex items-center gap-3 rounded-2xl border border-line bg-surface-2 p-4 shadow-xs">
                    <span aria-hidden className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-lumen-500/10 text-lumen-600 dark:text-lumen-400"><I className="h-5 w-5" /></span>
                    <div className="min-w-0 flex-1 text-sm">
                      <p className="font-medium text-ink">{when(h.startedAt)}</p>
                      <p className="text-xs text-ink-3">{h.minutes ? `${h.minutes} min` : 'open'} · {h.lines} line(s)</p>
                    </div>
                    {h.chatId && <Link className="text-sm font-medium text-lumen-700 hover:underline dark:text-lumen-300" href={`/?chat=${h.chatId}`}>chat</Link>}
                  </li>
                );
              })}
            </ul>
          </section>
        ) : null}
        {!liveNow && (
          <Examples title="What a session sounds like" note="Spoken out loud, then kept as text if you tick “Save”.">
            <div className="grid gap-4 md:grid-cols-2">
              {[[Camera, 'Camera on a physics diagram', [['You', 'What is this diagram showing?'], ['Lumen', 'It is a lever. The triangle is the fulcrum; the small weight far from it can lift the big one close to it.']]],
                [Monitor, 'Sharing a browser tab', [['You', 'Why is this formula giving an error?'], ['Lumen', 'The range ends at B12 but your data stops at B10, so it is adding two empty cells as text. Change it to B2:B10.']]]].map(([I, head, said]) => (
                <ExampleCard key={head}>
                  <p className="mb-3 flex items-center gap-2 text-xs font-semibold text-ink-2"><I aria-hidden className="h-3.5 w-3.5 text-lumen-600 dark:text-lumen-400" />{head}</p>
                  <div className="space-y-2">{said.map(([who, text]) => <p key={text} className={cn('rounded-xl px-3 py-2', who === 'You' ? 'bg-ink/[0.04]' : 'bg-lumen-500/[0.07]')}><b>{who}:</b> {text}</p>)}</div>
                </ExampleCard>
              ))}
            </div>
          </Examples>
        )}
      </ToolLayout>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Recorder

function bestAudioType() {
  if (typeof MediaRecorder === 'undefined') return null;
  return ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/webm', 'audio/mp4'].find((t) => MediaRecorder.isTypeSupported(t)) ?? '';
}

// The microphone's loudness over the last few seconds, as bars (flat when nothing is recording).
const BARS = 56;
function LiveWave({ stream }) {
  const [levels, setLevels] = useState(() => Array(BARS).fill(0));
  useEffect(() => {
    if (!stream) { setLevels(Array(BARS).fill(0)); return undefined; }
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return undefined;
    const ctx = new Ctx();
    const an = ctx.createAnalyser();
    an.fftSize = 512;
    ctx.createMediaStreamSource(stream).connect(an);
    const buf = new Uint8Array(an.fftSize);
    let raf = 0;
    let last = 0;
    const tick = (t) => {
      raf = requestAnimationFrame(tick);
      if (t - last < 70) return;
      last = t;
      an.getByteTimeDomainData(buf);
      let sum = 0;
      for (const v of buf) sum += ((v - 128) / 128) ** 2;
      const rms = Math.min(1, Math.sqrt(sum / buf.length) * 4);
      setLevels((l) => [...l.slice(1), rms]);
    };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); ctx.close().catch(() => {}); };
  }, [stream]);
  if (!stream) {
    return <div aria-hidden className="flex h-16 items-center px-2"><div className="h-0.5 w-full rounded-full bg-ink/15" /></div>;
  }
  return (
    <div aria-hidden className="flex h-16 items-center justify-center gap-[3px]">
      {levels.map((v, i) => (
        <span key={i} className={cn('w-1 rounded-full transition-[height] duration-fast', stream ? 'bg-lumen-500' : 'bg-ink/15')} style={{ height: `${Math.max(6, Math.round(v * 100))}%` }} />
      ))}
    </div>
  );
}

const KINDS = [['lecture', 'Lecture'], ['meeting', 'Meeting'], ['other', 'Other']];
const SAMPLE_NOTES = {
  title: 'Physics class: Newton’s laws',
  summary: ['An object keeps still or keeps moving unless a force acts on it (first law).', 'Force = mass × acceleration: twice the push, twice the speed-up (second law).', 'Every push has an equal push back: a rocket pushes gas down, the gas pushes it up (third law).'],
  actions: [['Solve exercise 4.2, questions 1–6', 'Friday'], ['Bring a ruler and a spring balance for the lab', 'Monday']],
  transcript: ['[00:04] Teacher: Today we finish Newton’s three laws.', '[02:31] Teacher: F equals m a — write that in your notebook.', '[41:10] Teacher: Exercise 4.2 is due on Friday.'],
};

export function RecorderTab({ status, refresh, open }) {
  const { list, setList, msg, setMsg } = useStudioList('/api/studio/recordings', 'recordings');
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState('lecture');
  const [rec, setRec] = useState(null); // { recorder, started, stream }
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
      setRec({ recorder, started, stream });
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

  const controls = (
    <>
      <Panel title="Record a lecture or meeting" Icon={Mic}>
        <div className="space-y-4">
          <label className="block"><span className={fieldLabel}>Title</span>
            <input aria-label="Recording title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={118} placeholder="e.g. History class, chapter 4" className={field} />
          </label>
          <div><p className={fieldLabel}>Kind</p><Segmented label="Kind" value={kind} onChange={setKind} options={KINDS} /></div>
          <div className={cn('rounded-2xl border p-4 text-center transition duration-base', rec ? 'border-lumen-500/40 bg-lumen-500/[0.06]' : 'border-line bg-surface-1')}>
            <LiveWave stream={rec?.stream ?? null} />
            <p className="tabular mt-1 text-2xl font-semibold tracking-tight text-ink">{mmss(rec ? secs : 0)}</p>
            <div className="mt-3 flex justify-center">
              {rec ? (
                <Button size="lg" variant="danger" className="rounded-full px-6" onClick={stopRec}><Square aria-hidden className="h-4 w-4" />Stop and make notes ({mmss(secs)})</Button>
              ) : (
                <Button size="lg" className="rounded-full px-7" onClick={startRec} disabled={busy}><CircleDot aria-hidden className="h-5 w-5" />Record</Button>
              )}
            </div>
          </div>
          <input ref={filePick} type="file" accept="audio/*,video/webm" className="hidden" aria-label="Choose a recording"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) send(f, f.name, 0); e.target.value = ''; }} />
          <Button variant="secondary" className="w-full" disabled={busy || Boolean(rec)} loading={busy} onClick={() => filePick.current?.click()}>
            {!busy && <Upload aria-hidden className="h-4 w-4" />}{busy ? 'Uploading…' : 'Upload a recording'}
          </Button>
          <p className={muted}>You get a word-for-word transcript (in the language spoken), a summary and the action items. The audio itself is not kept. Up to {maxMb} MB (about 90 minutes recorded here).</p>
          <UsageMeter status={status} what="recordings" label="recordings" />
        </div>
      </Panel>
      <Tip>{tips('recorder').note}</Tip>
    </>
  );

  return (
    <div aria-label="Recorder">
      <ToolLayout controls={controls}>
        <Message text={msg} />
        {detail ? (
          <Panel aria-label="Recording notes" className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="min-w-0 flex-1 text-lg font-semibold tracking-[-0.01em] text-ink">{detail.title}</h2>
              {detail.status === 'done' && (detail.chatId
                ? <Link className="text-sm font-medium text-lumen-700 hover:underline dark:text-lumen-300" href={`/?chat=${detail.chatId}`}>Open the chat</Link>
                : <Button variant="secondary" onClick={() => toChat(detail.id)}><MessageSquare aria-hidden className="h-4 w-4" />Ask about it in a chat</Button>)}
              <IconButton label="Close notes" size="icon-sm" onClick={() => setOpenId(null)}><XClose aria-hidden className="h-4 w-4" /></IconButton>
            </div>
            <p className="flex flex-wrap items-center gap-2 text-sm text-ink-2"><StatusPill status={detail.status} />{detail.error && <span>{detail.error}</span>}</p>
            {detail.summary && <div className="text-sm"><Markdown text={detail.summary} /></div>}
            {detail.actionItems?.length > 0 && (
              <div>
                <h3 className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-ink"><ListChecks aria-hidden className="h-4 w-4 text-lumen-600 dark:text-lumen-400" />Action items</h3>
                <ul className="grid gap-2 sm:grid-cols-2">{detail.actionItems.map((a, i) => <li key={i} className="rounded-xl border border-line bg-surface-1 px-3 py-2 text-sm">{a.text}{(a.who || a.when) && <span className="text-xs text-ink-3"> · {[a.who, a.when].filter(Boolean).join(' · ')}</span>}</li>)}</ul>
              </div>
            )}
            {detail.transcript && <details className="rounded-xl border border-line bg-surface-1 px-3 py-2"><summary className="cursor-pointer text-sm font-semibold text-ink">Transcript</summary><pre className="mt-2 max-h-96 overflow-auto whitespace-pre-wrap text-xs text-ink-2">{detail.transcript}</pre></details>}
          </Panel>
        ) : list?.length === 0 && (
          <StageEmpty Icon={Mic} title="Your notes will appear here" body="Record a class or a meeting, or upload one. A few minutes later you get the transcript, a short summary and every task that was mentioned." />
        )}

        {list === null ? <Loading /> : list.length > 0 && (
          <section aria-label="Your recordings">
            <SectionHead title="Your recordings" count={list.length} />
            <ul className={gridCards}>
              {list.map((r) => (
                <li key={r.id} aria-label={r.title}
                  className={cn('group flex flex-col rounded-2xl border bg-surface-2 p-4 shadow-xs transition duration-base ease-out hover:-translate-y-0.5 hover:shadow-md', openId === r.id ? 'border-lumen-500/50' : 'border-line hover:border-line-strong')}>
                  <button type="button" className="min-w-0 flex-1 text-left focus-visible:outline-none" onClick={() => setOpenId(r.id)}>
                    <span className="flex items-center gap-2"><StatusPill status={r.status} />{r.seconds > 0 && <span className="tabular inline-flex items-center gap-1 text-xs text-ink-3"><Clock aria-hidden className="h-3 w-3" />{mmss(r.seconds)}</span>}</span>
                    <span className="mt-2 block truncate font-medium text-ink">{r.title}</span>
                    {r.summary && <span className="mt-1 line-clamp-3 block text-sm text-ink-2">{plain(r.summary)}</span>}
                    <span className="mt-2 block text-xs text-ink-3">{when(r.createdAt)}{r.actionItems?.length ? ` · ${r.actionItems.length} action item(s)` : ''}</span>
                  </button>
                  <div className="mt-3 flex justify-end border-t border-line pt-2">
                    <IconButton label={`Delete ${r.title}`} size="icon-sm" className="text-ink-3 hover:text-danger" onClick={() => remove(r.id)}><Trash2 aria-hidden className="h-4 w-4" /></IconButton>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}

        {list !== null && (
          <Examples title="What you get" note="From a 45-minute class.">
            <ExampleCard className="grid gap-4 lg:grid-cols-3">
              <div className="lg:col-span-2">
                <p className="mb-2 font-semibold text-ink">{SAMPLE_NOTES.title}</p>
                <ul className="list-disc space-y-1 pl-5 text-ink-2">{SAMPLE_NOTES.summary.map((s) => <li key={s}>{s}</li>)}</ul>
                <p className="mb-1 mt-3 text-xs font-semibold uppercase tracking-wider text-ink-3">Transcript</p>
                <div className="space-y-0.5 font-mono text-xs text-ink-3">{SAMPLE_NOTES.transcript.map((t) => <p key={t}>{t}</p>)}</div>
              </div>
              <div>
                <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-ink-3"><ListChecks aria-hidden className="h-3.5 w-3.5" />Action items</p>
                <ul className="space-y-2">{SAMPLE_NOTES.actions.map(([t, w]) => <li key={t} className="rounded-xl border border-line bg-surface-1 px-3 py-2 text-ink-2">{t}<span className="text-xs text-ink-3"> · {w}</span></li>)}</ul>
              </div>
            </ExampleCard>
          </Examples>
        )}
      </ToolLayout>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Podcast

// The episode's real waveform (decoded in the browser the first time it is played) with progress;
// a click on it jumps there. Until then, a quiet flat line.
function Waveform({ src, audioRef }) {
  const [peaks, setPeaks] = useState(null);
  const [progress, setProgress] = useState(0);
  const loading = useRef(false);
  useEffect(() => {
    const a = audioRef.current;
    if (!a) return undefined;
    const onTime = () => setProgress(a.duration ? a.currentTime / a.duration : 0);
    const onPlay = async () => {
      if (loading.current) return;
      loading.current = true;
      try {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        const buf = await (await fetch(src)).arrayBuffer();
        const ctx = new Ctx();
        const audio = await ctx.decodeAudioData(buf);
        ctx.close().catch(() => {});
        const ch = audio.getChannelData(0);
        const step = Math.max(1, Math.floor(ch.length / 96));
        const out = Array.from({ length: 96 }, (_, i) => {
          let m = 0;
          for (let j = i * step; j < Math.min(ch.length, (i + 1) * step); j += 32) m = Math.max(m, Math.abs(ch[j]));
          return m;
        });
        const max = Math.max(...out, 0.01);
        setPeaks(out.map((v) => v / max));
      } catch { /* the plain player still works */ }
    };
    a.addEventListener('timeupdate', onTime);
    a.addEventListener('play', onPlay);
    return () => { a.removeEventListener('timeupdate', onTime); a.removeEventListener('play', onPlay); };
  }, [src, audioRef]);
  const seek = (e) => {
    const a = audioRef.current;
    if (!a?.duration) return;
    const r = e.currentTarget.getBoundingClientRect();
    a.currentTime = ((e.clientX - r.left) / r.width) * a.duration;
  };
  if (!peaks) {
    return (
      <div aria-hidden onClick={seek} className="flex h-14 cursor-pointer items-center">
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-ink/15"><div className="h-full rounded-full bg-lumen-500" style={{ width: `${progress * 100}%` }} /></div>
      </div>
    );
  }
  return (
    <div aria-hidden onClick={seek} className="flex h-14 cursor-pointer items-center gap-[2px]">
      {peaks.map((v, i) => (
        <span key={i} className={cn('flex-1 rounded-full transition-colors duration-fast', i / peaks.length < progress ? 'bg-lumen-500' : 'bg-ink/20')} style={{ height: `${Math.max(8, Math.round(v * 100))}%` }} />
      ))}
    </div>
  );
}

function Episode({ p, highlighted, onRemove }) {
  const audioRef = useRef(null);
  return (
    <li aria-label={p.title} className={cn('rounded-2xl border bg-surface-2 p-4 shadow-xs transition duration-base ease-out hover:shadow-md', highlighted ? 'border-lumen-500/60 ring-2 ring-lumen-500/30' : 'border-line')}>
      <div className="flex items-start gap-3">
        <span aria-hidden className="grid h-14 w-14 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-lumen-400/40 to-lumen-700/30 text-lumen-700 dark:text-lumen-200"><Headphones className="h-6 w-6" /></span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold text-ink">{p.title}</p>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-3">
            <StatusPill status={p.status} />{p.error && <span className="text-danger">{p.error}</span>}
            <span>from {p.source.name || p.source.kind}</span><span>· {LANGS.find(([v]) => v === p.language)?.[1]}</span>{p.seconds ? <span className="tabular">· {mmss(p.seconds)}</span> : null}
          </p>
        </div>
        {p.audioUrl && (
          <Tooltip content="Download">
            <a className="grid h-8 w-8 place-items-center rounded-md text-ink-2 hover:bg-ink/[0.06] hover:text-ink" href={imageUrl(p.audioUrl)} download={`${p.title}.wav`} aria-label={`Download ${p.title}`}><Download aria-hidden className="h-4 w-4" /></a>
          </Tooltip>
        )}
        <IconButton label={`Delete ${p.title}`} size="icon-sm" className="text-ink-3 hover:text-danger" onClick={() => onRemove(p.id)}><Trash2 aria-hidden className="h-4 w-4" /></IconButton>
      </div>
      {p.audioUrl && (
        <div className="mt-4 space-y-2">
          <Waveform src={imageUrl(p.audioUrl)} audioRef={audioRef} />
          <audio ref={audioRef} controls preload="none" src={imageUrl(p.audioUrl)} aria-label={`Play ${p.title}`} className="h-10 w-full" />
        </div>
      )}
      {p.script?.length > 0 && (
        <details className="mt-3 rounded-xl border border-line bg-surface-1 px-3 py-2">
          <summary className="cursor-pointer text-sm font-medium text-ink">Script ({p.script.length} lines)</summary>
          <ol className="mt-2 space-y-1.5 text-sm text-ink-2">{p.script.map((l, i) => <li key={i}><b className="text-ink">{l.speaker}:</b> {l.text}</li>)}</ol>
        </details>
      )}
    </li>
  );
}

const SAMPLE_SCRIPT = [
  ['Riya', 'So how do plants actually eat? They don’t have mouths.'],
  ['Arjun', 'They make their own food. The leaves take in sunlight, water from the roots and carbon dioxide from the air.'],
  ['Riya', 'And turn that into… what, exactly?'],
  ['Arjun', 'Glucose, a sugar. That’s the food. Oxygen is what’s left over, and it goes out into the air.'],
  ['Riya', 'So the oxygen we breathe is a by-product of a plant’s lunch.'],
  ['Arjun', 'Pretty much. That’s photosynthesis, and the green pigment doing the work is chlorophyll.'],
];

// Reads the sample aloud with the browser's own voices (nothing is sent anywhere).
function useSampleVoice() {
  const [speaking, setSpeaking] = useState(false);
  const [can, setCan] = useState(false);
  useEffect(() => {
    const ok = 'speechSynthesis' in window;
    setCan(ok);
    return () => { if (ok) window.speechSynthesis.cancel(); };
  }, []);
  function toggle() {
    if (!can) return;
    const s = window.speechSynthesis;
    if (speaking) { s.cancel(); setSpeaking(false); return; }
    const voices = s.getVoices().filter((v) => v.lang?.startsWith('en'));
    SAMPLE_SCRIPT.forEach(([who, text], i) => {
      const u = new SpeechSynthesisUtterance(text);
      u.voice = voices[who === 'Riya' ? 0 : Math.min(1, voices.length - 1)] ?? null;
      u.pitch = who === 'Riya' ? 1.15 : 0.9;
      if (i === SAMPLE_SCRIPT.length - 1) u.onend = () => setSpeaking(false);
      s.speak(u);
    });
    setSpeaking(true);
  }
  return { can, speaking, toggle };
}

const LENGTHS = [2, 3, 4, 5].map((m) => [m, `${m} min`]);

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
  const sample = useSampleVoice();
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

  const controls = (
    <>
      <Panel as="form" onSubmit={make} title="Make an episode" Icon={Headphones}>
        <div className="space-y-4">
          <div className="space-y-3 rounded-2xl border border-dashed border-line-strong bg-surface-1 p-4">
            <label className="block"><span className={fieldLabel}>Make it from</span>
              <select aria-label="Make it from" value={from} onChange={(e) => { setFrom(e.target.value); setPick(''); }} className={field}>
                <option value="document">A file (PDF, notes…)</option><option value="chat">A chat</option><option value="text">Pasted text</option>
              </select>
            </label>
            {from === 'document' && (
              <select aria-label="File" required value={pick} onChange={(e) => setPick(e.target.value)} className={field}>
                <option value="">{docs.length ? 'Pick a file…' : 'Upload a PDF in a chat first'}</option>{docs.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            )}
            {from === 'chat' && (
              <select aria-label="Chat" required value={pick} onChange={(e) => setPick(e.target.value)} className={field}>
                <option value="">Pick a chat…</option>{chats.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
              </select>
            )}
            {from === 'text' && <textarea aria-label="Text for the podcast" required rows={5} maxLength={30000} value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste notes or an article" className={field} />}
            {from === 'document' && !docs.length && <p className={muted}>Attach a PDF to any chat (the paperclip), then pick it here.</p>}
          </div>
          <label className="block"><span className={fieldLabel}>Language</span>
            <select aria-label="Podcast language" value={language} onChange={(e) => setLanguage(e.target.value)} className={field}>{LANGS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
          </label>
          <div><p className={fieldLabel}>Length</p><Segmented label="Length in minutes" value={minutes} onChange={setMinutes} options={LENGTHS} /></div>
          <Button type="submit" size="lg" className="w-full" loading={busy}>{busy ? 'Starting…' : <><Wand2 aria-hidden className="h-4 w-4" />Make the episode</>}</Button>
          <p className={muted}>Riya asks, Arjun explains — only from your material. Takes a minute or two; you get a notification.</p>
          <UsageMeter status={status} what="podcasts" label="episodes" />
        </div>
      </Panel>
      <Tip>{tips('podcast').note}</Tip>
    </>
  );

  return (
    <div aria-label="Podcast">
      <ToolLayout controls={controls}>
        <Message text={msg} />
        {list === null ? <Loading /> : list.length === 0 ? (
          <StageEmpty Icon={Headphones} title="Your episodes will appear here" body="Pick a PDF, a chat or some notes. Two hosts talk it through in a short episode you can play here or download." />
        ) : (
          <section aria-label="Your episodes">
            <SectionHead title="Your episodes" count={list.length} />
            <ul className="grid gap-4">{list.map((p) => <Episode key={p.id} p={p} highlighted={open === p.id} onRemove={remove} />)}</ul>
          </section>
        )}
        {list !== null && (
          <Examples title="A sample script" note="An episode made from a page of biology notes.">
            <ExampleCard>
              <div className="mb-3 flex flex-wrap items-center gap-3">
                <span aria-hidden className="grid h-12 w-12 place-items-center rounded-xl bg-gradient-to-br from-lumen-400/40 to-lumen-700/30 text-lumen-700 dark:text-lumen-200"><Headphones className="h-5 w-5" /></span>
                <div className="min-w-0 flex-1"><p className="font-semibold text-ink">How plants eat</p><p className="text-xs text-ink-3">2 min · English · Riya and Arjun</p></div>
                {sample.can && <Button variant="secondary" size="sm" aria-pressed={sample.speaking} onClick={sample.toggle}>{sample.speaking ? <><Square aria-hidden className="h-3.5 w-3.5" />Stop</> : <><Volume2 aria-hidden className="h-3.5 w-3.5" />Listen</>}</Button>}
              </div>
              <ol className="space-y-1.5 text-ink-2">{SAMPLE_SCRIPT.map(([who, t]) => <li key={t}><b className="text-ink">{who}:</b> {t}</li>)}</ol>
              {sample.can && <p className="mt-3 text-xs text-ink-3">“Listen” uses your browser’s built-in voice; real episodes have two recorded AI voices.</p>}
            </ExampleCard>
          </Examples>
        )}
      </ToolLayout>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Video

const ytId = (url) => /(?:v=|youtu\.be\/|shorts\/|live\/)([\w-]{11})/.exec(url ?? '')?.[1];
const SAMPLE_VIDEO = {
  title: 'Introduction to the water cycle (12 min lecture)',
  gist: 'Water keeps moving between the sea, the air and the land, powered by the sun.',
  chapters: [[0, 'Why the water cycle matters', 'Every drop has been around for millions of years.'], [95, 'Evaporation', 'The sun heats seas and lakes; water rises as vapour.'], [260, 'Condensation', 'Vapour cools high up and forms clouds.'], [430, 'Precipitation', 'Rain, snow and hail bring it back down.'], [610, 'Collection', 'Rivers and ground water carry it back to the sea.']],
};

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

  const controls = (
    <>
      <Panel as="form" onSubmit={(e) => { e.preventDefault(); submit({ body: { url, language } }); }} title="Summarise a video" Icon={MonitorPlay}>
        <div className="space-y-4">
          <label className="block"><span className={fieldLabel}>YouTube link</span>
            <input aria-label="YouTube link" type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://www.youtube.com/watch?v=…" className={field} />
          </label>
          <label className="block"><span className={fieldLabel}>Summary language</span>
            <select aria-label="Summary language" value={language} onChange={(e) => setLanguage(e.target.value)} className={field}>{LANGS.map(([v2, l]) => <option key={v2} value={v2}>{l}</option>)}</select>
          </label>
          <Button type="submit" size="lg" className="w-full" disabled={!url} loading={busy}><Sparkles aria-hidden className="h-4 w-4" />Summarise</Button>
          <div className="flex items-center gap-3 text-xs text-ink-3"><span className="h-px flex-1 bg-line" />or<span className="h-px flex-1 bg-line" /></div>
          <input ref={filePick} type="file" accept="video/mp4,video/webm,video/quicktime" className="hidden" aria-label="Choose a video" onChange={(e) => { const f = e.target.files?.[0]; if (f) uploadFile(f); e.target.value = ''; }} />
          <Button variant="secondary" className="w-full" disabled={busy} onClick={() => filePick.current?.click()}><Upload aria-hidden className="h-4 w-4" />Upload a video (up to {status?.limits.videoMb ?? 50} MB)</Button>
          <UsageMeter status={status} what="videos" label="videos" />
        </div>
      </Panel>
      <Tip>{tips('video').note}</Tip>
    </>
  );

  const yt = v?.source.kind === 'youtube' && ytId(v.source.url);
  return (
    <div aria-label="Video">
      <ToolLayout controls={controls}>
        <Message text={msg} />
        {v ? (
          <Panel aria-label="Video summary" className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="min-w-0 flex-1 text-lg font-semibold tracking-[-0.01em] text-ink">{v.title}</h2>
              {v.status !== 'done' && <StatusPill status={v.status} />}
              {v.status === 'done' && (v.chatId
                ? <Link className="text-sm font-medium text-lumen-700 hover:underline dark:text-lumen-300" href={`/?chat=${v.chatId}`}>Open the chat</Link>
                : <Button variant="secondary" onClick={() => toChat(v.id)}><MessageSquare aria-hidden className="h-4 w-4" />Ask about it in a chat</Button>)}
              <IconButton label="Close summary" size="icon-sm" onClick={() => setOpenId(null)}><XClose aria-hidden className="h-4 w-4" /></IconButton>
            </div>
            {v.error && <p className="text-sm text-danger">{v.error}</p>}
            <div className={cn('grid gap-5', (yt || v.chapters.length > 0) && 'xl:grid-cols-[minmax(0,1fr)_22rem]')}>
              <div className="space-y-4">
                {yt ? (
                  <div className="aspect-video overflow-hidden rounded-xl bg-stone-950">
                    <iframe key={at} title={v.title} className="h-full w-full" allow="autoplay; encrypted-media; picture-in-picture" allowFullScreen
                      src={`https://www.youtube-nocookie.com/embed/${yt}?start=${at}${at ? '&autoplay=1' : ''}`} />
                  </div>
                ) : (
                  <Stage className="flex aspect-video items-center justify-center"><span aria-hidden className="stage-orb"><Film className="h-8 w-8" /></span></Stage>
                )}
                {v.summary && <div className="text-sm"><Markdown text={v.summary} /></div>}
              </div>
              {v.chapters.length > 0 && (
                <div>
                  <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-ink-3">Chapters</h3>
                  <ol className="space-y-1 text-sm xl:max-h-[32rem] xl:overflow-y-auto" aria-label="Chapters">
                    {v.chapters.map((c, i) => (
                      <li key={i} className="rounded-xl px-2 py-1.5 hover:bg-ink/[0.04]">
                        {v.source.kind === 'youtube' ? <button type="button" className="tabular rounded-md bg-lumen-500/10 px-1.5 font-mono text-xs font-semibold text-lumen-700 hover:bg-lumen-500/20 dark:text-lumen-300" onClick={() => setAt(c.at)}>{mmss(c.at)}</button> : <span className="tabular font-mono text-xs text-ink-3">{mmss(c.at)}</span>}
                        {' '}<b className="text-ink">{c.title}</b>{c.note && <span className="block pl-0.5 text-ink-3"><span className="sr-only"> — </span>{c.note}</span>}
                      </li>
                    ))}
                  </ol>
                </div>
              )}
            </div>
          </Panel>
        ) : (
          <StageEmpty Icon={MonitorPlay} title={list?.length ? 'Pick a video to see its summary' : 'Paste a YouTube link to start'}
            body="You get a short summary and chapters with times. Click a time to jump the player there." />
        )}

        {list === null ? <Loading /> : list.length > 0 && (
          <section aria-label="Your videos">
            <SectionHead title="Your videos" count={list.length} />
            <ul className={gridCards}>
              {list.map((x) => {
                const id = x.source.kind === 'youtube' && ytId(x.source.url);
                return (
                  <li key={x.id} aria-label={x.title} className={cn('group overflow-hidden rounded-2xl border bg-surface-2 shadow-xs transition duration-base ease-out hover:-translate-y-0.5 hover:shadow-md', openId === x.id ? 'border-lumen-500/50' : 'border-line hover:border-line-strong')}>
                    <button type="button" className="block w-full text-left focus-visible:outline-none" onClick={() => { setOpenId(x.id); setAt(0); }}>
                      <span className="relative block aspect-video bg-surface-1">
                        {id ? <img src={`https://i.ytimg.com/vi/${id}/mqdefault.jpg`} alt="" loading="lazy" referrerPolicy="no-referrer" className="h-full w-full object-cover" />
                          : <span aria-hidden className="grid h-full place-items-center text-ink-3"><Film className="h-8 w-8" /></span>}
                        <span aria-hidden className="absolute inset-0 grid place-items-center bg-black/0 transition group-hover:bg-black/30"><span className="grid h-11 w-11 place-items-center rounded-full bg-white/90 text-stone-900 opacity-0 shadow-md transition group-hover:opacity-100"><Play className="h-5 w-5" /></span></span>
                      </span>
                      <span className="block p-3">
                        <span className="block truncate font-medium text-ink">{x.title}</span>
                        <span className="mt-1 flex flex-wrap items-center gap-2 text-xs text-ink-3"><StatusPill status={x.status} />{when(x.createdAt)}{x.chapters?.length ? ` · ${x.chapters.length} chapters` : ''}</span>
                      </span>
                    </button>
                    <div className="flex justify-end border-t border-line px-2 py-1">
                      <IconButton label={`Delete ${x.title}`} size="icon-sm" className="text-ink-3 hover:text-danger" onClick={() => remove(x.id)}><Trash2 aria-hidden className="h-4 w-4" /></IconButton>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        {list !== null && (
          <Examples title="What a summary looks like" note="From a 12-minute lecture.">
            <ExampleCard className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
              <div>
                <p className="font-semibold text-ink">{SAMPLE_VIDEO.title}</p>
                <p className="mt-1 text-ink-2">{SAMPLE_VIDEO.gist}</p>
              </div>
              <ol className="space-y-1.5">
                {SAMPLE_VIDEO.chapters.map(([t, head, note]) => (
                  <li key={t}><span className="tabular rounded-md bg-lumen-500/10 px-1.5 font-mono text-xs font-semibold text-lumen-700 dark:text-lumen-300">{mmss(t)}</span> <b className="text-ink">{head}</b><span className="block text-xs text-ink-3">{note}</span></li>
                ))}
              </ol>
            </ExampleCard>
          </Examples>
        )}
      </ToolLayout>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Pictures (own Gemini key: make and edit; otherwise free Pollinations: make only)

const STYLES = [
  ['cartoon', 'Cartoon', 'in a bold cartoon illustration style, clean outlines, flat bright colours'],
  ['realistic', 'Realistic', 'photorealistic, natural light, a detailed photograph'],
  ['watercolor', 'Watercolor', 'as a soft watercolour painting on textured paper'],
  ['anime', 'Anime-style', 'as an anime-style illustration with cel shading'],
  ['3d', '3D', 'as a 3D render with soft studio lighting and clay-like materials'],
  ['poster', 'Poster', 'as a vintage travel poster with bold shapes and a limited colour palette'],
];
const SHAPES = [['square', 'Square', Square], ['portrait', 'Portrait', RectangleVertical], ['landscape', 'Landscape', RectangleHorizontal]];
const SHAPE_BOX = { square: 'aspect-square', portrait: 'aspect-[3/4]', landscape: 'aspect-[4/3]' };
const IDEAS = ['Darjeeling tea stall at sunrise', 'Kolkata tram in the rain', 'Durga Puja pandal at night', 'A tiger resting in the Sundarbans mangroves', 'Howrah Bridge over the Hooghly at dawn', 'A clay cup of chai on a wooden bench'];
const withStyle = (prompt, style) => {
  const s = STYLES.find(([k]) => k === style);
  return s ? `${prompt.trim().replace(/[.,;\s]+$/, '')}, ${s[2]}` : prompt;
};
// Example pictures, bundled with the app (public/examples/pictures). Each was made once by Pollinations
// from exactly these words plus the style's wording (withStyle), in this shape.
const EXAMPLES = [
  ['tea-stall', 'Darjeeling tea stall at sunrise', 'watercolor', 'landscape'], ['tram', 'Kolkata tram in the rain', 'realistic', 'portrait'],
  ['pandal', 'Durga Puja pandal at night', 'poster', 'portrait'], ['tiger', 'A tiger resting in the Sundarbans mangroves', 'cartoon', 'landscape'],
  ['howrah', 'Howrah Bridge over the Hooghly at dawn', 'anime', 'landscape'],
];

function ExampleImage({ slug, prompt, style, shape, onUse, onMissing }) {
  const [state, setState] = useState('loading');
  if (state === 'error') return null;
  const styleName = STYLES.find(([k]) => k === style)?.[1];
  return (
    <li className="group relative mb-4 break-inside-avoid overflow-hidden rounded-2xl border border-dashed border-line-strong bg-surface-2">
      <div className={cn('relative', SHAPE_BOX[shape])}>
        {state === 'loading' && <div aria-hidden className="shimmer-card absolute inset-0" />}
        <img src={`/examples/pictures/${slug}.jpg`} alt={`Example: ${prompt}, ${styleName}`} loading="lazy"
          onLoad={() => setState('ok')} onError={() => { setState('error'); onMissing(); }} className={cn('h-full w-full object-cover transition-opacity duration-slow', state === 'ok' ? 'opacity-100' : 'opacity-0')} />
        <span className="absolute left-2 top-2 rounded-full bg-stone-950/70 px-2 py-0.5 text-2xs font-semibold uppercase tracking-wider text-white">Example</span>
      </div>
      <div className="flex items-center gap-2 p-3">
        <p className="min-w-0 flex-1 text-xs text-ink-2"><span className="line-clamp-2">{prompt}</span><span className="text-ink-3">{styleName}</span></p>
        {onUse && <Button variant="subtle" size="xs" onClick={() => onUse(prompt, style, shape)}>Use this</Button>}
      </div>
    </li>
  );
}

export function PicturesTab({ status, refresh }) {
  const [list, setList] = useState(null);
  const [prompt, setPrompt] = useState('');
  const [style, setStyle] = useState(null);
  const [shape, setShape] = useState('square');
  const [editing, setEditing] = useState([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [view, setView] = useState(null);
  const [missing, setMissing] = useState(0);
  const box = useRef(null);
  const toast = useToast();
  const available = status?.imagesAvailable;
  const free = status?.imagesSource === 'free'; // Pollinations: new pictures only, no editing
  useEffect(() => { if (available) api('/api/studio/images').then((r) => setList(r.images)).catch((e) => setMsg(e.message)); }, [available]);

  async function makeFrom(text, editIds = []) {
    setBusy(true); setMsg('');
    try {
      const r = await api('/api/studio/images', { method: 'POST', body: { prompt: text, editIds, aspect: shape } });
      setList((l) => [r.image, ...(l ?? [])]);
      setEditing([]);
      refresh?.();
    } catch (err) { setMsg(err.message); } finally { setBusy(false); }
  }
  function make(e) {
    e.preventDefault();
    makeFrom(editing.length ? prompt : withStyle(prompt, style), editing);
  }
  async function remove(id) {
    if (!window.confirm('Delete this picture?')) return;
    try { await api(`/api/studio/images/${id}`, { method: 'DELETE' }); setList((l) => l.filter((x) => x.id !== id)); setView((v) => (v?.id === id ? null : v)); } catch (err) { setMsg(err.message); }
  }
  async function copyPrompt(g) {
    try { await navigator.clipboard.writeText(g.prompt); toast({ title: 'Prompt copied' }); } catch { setMsg('Copying is blocked in this browser.'); }
  }
  function use(text, st = null, sh = null) {
    setPrompt(text);
    if (st !== null) setStyle(st);
    if (sh) setShape(sh);
    box.current?.focus();
    box.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }
  const used = status?.usedToday?.images ?? 0;
  const out = status?.perDay?.images ? used >= status.perDay.images : false;

  const controls = status && !available ? (
    <Panel title="Make and edit pictures" Icon={ImageIcon}>
      <p className="text-sm leading-relaxed text-ink-2">Google does not include picture-making in the free Gemini tier, so this needs your own Gemini key with billing switched on in Google AI Studio. Pictures you make are then billed to your own Google account, not shared with anyone.</p>
      <Link href="/?settings=aikey" className="mt-4 inline-flex text-sm font-medium text-lumen-700 underline dark:text-lumen-300">Add your own key in Settings → AI key</Link>
    </Panel>
  ) : (
    <>
      <Panel as="form" onSubmit={make} title={editing.length ? `Edit ${editing.length} picture${editing.length > 1 ? 's' : ''}` : 'Describe your picture'} Icon={editing.length ? Wand2 : ImageIcon}>
        <div className="space-y-4">
          <textarea ref={box} aria-label="Describe the picture" required minLength={3} maxLength={2000} rows={4} value={prompt} onChange={(e) => setPrompt(e.target.value)}
            placeholder={editing.length ? 'What to change, e.g. "make it night time"' : 'e.g. A watercolour of a yellow taxi in Kolkata rain'} className={cn(field, 'resize-y')} />
          {!editing.length && <PromptChips prompts={IDEAS.slice(0, 4)} onPick={(p) => use(p)} disabled={busy} />}
          {!editing.length && <div><p className={fieldLabel}>Style</p><ChipToggle label="Style" value={style} onChange={setStyle} options={STYLES.map(([k, l]) => [k, l])} disabled={busy} /></div>}
          <div><p className={fieldLabel}>Shape</p><Segmented label="Shape" value={shape} onChange={setShape} options={SHAPES} disabled={busy} /></div>
          <Button type="submit" size="lg" className="w-full" loading={busy} disabled={out}>{busy ? 'Making…' : editing.length ? <><Wand2 aria-hidden className="h-4 w-4" />Edit</> : <><Sparkles aria-hidden className="h-4 w-4" />Make</>}</Button>
          {editing.length > 0 && <button type="button" className="w-full text-center text-sm font-medium text-lumen-700 hover:underline dark:text-lumen-300" onClick={() => setEditing([])}>Start fresh instead</button>}
          <UsageMeter status={status} what="images" label="pictures" />
          <p className={muted}>{free
            ? <>Made free by <a className="underline" href="https://pollinations.ai/" target="_blank" rel="noopener noreferrer">Pollinations</a> (only your description is sent). To edit or combine pictures, <Link href="/?settings=aikey" className="underline">add your own Gemini key</Link>.</>
            : 'Uses your own Gemini key. Tick pictures on the right to edit or combine them.'}</p>
        </div>
      </Panel>
      <Tip>{tips('pictures').note}</Tip>
    </>
  );

  const mine = list?.length > 0;
  return (
    <div aria-label="Pictures">
      <ToolLayout controls={controls}>
        <Message text={msg} />
        {available && list === null ? <Loading /> : (mine || busy) ? (
          <section aria-label="Your pictures">
            <SectionHead title="Your pictures" count={list?.length ?? 0} />
            <ul className="columns-[16rem] gap-4">
              {busy && <li className="mb-4 break-inside-avoid"><ShimmerCard className={SHAPE_BOX[shape]} /></li>}
              {(list ?? []).map((g) => {
                const picked = editing.includes(g.uploadId);
                return (
                  <li key={g.id} aria-label={g.prompt} className={cn('group relative mb-4 break-inside-avoid overflow-hidden rounded-2xl border bg-surface-2 shadow-xs transition duration-base ease-out hover:-translate-y-0.5 hover:shadow-md', picked ? 'border-lumen-500 ring-2 ring-lumen-500/40' : 'border-line')}>
                    <button type="button" onClick={() => setView(g)} aria-label={`Open ${g.prompt}`} className="block w-full focus-visible:outline-none">
                      <img src={imageUrl(g.url)} alt={g.prompt} loading="lazy" className="w-full" />
                    </button>
                    <div aria-hidden className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/75 via-black/0 to-black/0 opacity-0 transition duration-base group-focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100" />
                    <div className="absolute inset-x-0 bottom-0 flex items-end gap-2 p-2.5 opacity-0 transition duration-base group-focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100">
                      <p className="line-clamp-2 min-w-0 flex-1 text-xs text-white/90">{g.prompt}</p>
                      <div className="flex shrink-0 gap-0.5 rounded-xl bg-stone-950/60 p-0.5 backdrop-blur-sm">
                        <Tooltip content="Download"><a href={imageUrl(g.url)} download aria-label={`Download ${g.prompt}`} className="grid h-8 w-8 place-items-center rounded-lg text-white hover:bg-white/15"><Download aria-hidden className="h-4 w-4" /></a></Tooltip>
                        <IconButton label="Copy prompt" size="icon-sm" className="text-white hover:bg-white/15 hover:text-white" onClick={() => copyPrompt(g)}><Copy aria-hidden className="h-4 w-4" /></IconButton>
                        <IconButton label="Make again" size="icon-sm" className="text-white hover:bg-white/15 hover:text-white" disabled={busy || out} onClick={() => makeFrom(g.prompt)}><RotateCcw aria-hidden className="h-4 w-4" /></IconButton>
                        <IconButton label={`Delete ${g.prompt}`} size="icon-sm" className="text-white hover:bg-red-500/30 hover:text-white" onClick={() => remove(g.id)}><Trash2 aria-hidden className="h-4 w-4" /></IconButton>
                      </div>
                    </div>
                    {!free && (
                      <label className={cn('absolute left-2 top-2 flex items-center gap-1.5 rounded-full bg-stone-950/70 px-2 py-1 text-xs font-medium text-white transition', picked ? 'opacity-100' : 'opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100')}>
                        <input type="checkbox" checked={picked} disabled={!picked && editing.length >= 3} className="accent-lumen-500"
                          onChange={(e) => setEditing((cur) => (e.target.checked ? [...cur, g.uploadId] : cur.filter((x) => x !== g.uploadId)))} aria-label={`Edit ${g.prompt}`} />Edit
                      </label>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ) : (
          <StageEmpty Icon={ImageIcon} title="Your pictures will appear here" body={tips('pictures').what}>
            {available && IDEAS.slice(0, 3).map((p) => <Button key={p} variant="secondary" size="sm" onClick={() => use(p)}>{p}</Button>)}
          </StageEmpty>
        )}

        {missing < EXAMPLES.length && (
          <Examples title="Inspiration" note={available ? 'Made with Pollinations from the words shown. “Use this” copies the words, style and shape.' : 'Made with Pollinations from the words shown.'}>
            <ul className="columns-[15rem] gap-4">
              {EXAMPLES.map(([slug, p, st, sh]) => <ExampleImage key={slug} slug={slug} prompt={p} style={st} shape={sh} onUse={available ? use : null} onMissing={() => setMissing((n) => n + 1)} />)}
            </ul>
          </Examples>
        )}
      </ToolLayout>

      <Modal open={Boolean(view)} onOpenChange={(o) => { if (!o) setView(null); }} size="xl" title={view?.prompt ?? ''}
        description={view ? `Made ${when(view.createdAt)}` : ''}
        footer={view && (
          <div className="flex flex-wrap justify-end gap-2">
            <a href={imageUrl(view.url)} download className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line bg-surface-2 px-3.5 text-sm font-medium text-ink hover:border-line-strong"><Download aria-hidden className="h-4 w-4" />Download</a>
            <Button variant="secondary" onClick={() => copyPrompt(view)}><Copy aria-hidden className="h-4 w-4" />Copy prompt</Button>
            <Button variant="secondary" disabled={busy || out} onClick={() => { makeFrom(view.prompt); setView(null); }}><RotateCcw aria-hidden className="h-4 w-4" />Make again</Button>
            <Button variant="danger" onClick={() => remove(view.id)}><Trash2 aria-hidden className="h-4 w-4" />Delete</Button>
          </div>
        )}>
        {view && (
          <div className="space-y-3">
            <img src={imageUrl(view.url)} alt={view.prompt} className="mx-auto max-h-[65dvh] w-auto rounded-xl object-contain" />
            {view.note && <p className="text-sm text-ink-2">{view.note}</p>}
          </div>
        )}
      </Modal>
    </div>
  );
}
