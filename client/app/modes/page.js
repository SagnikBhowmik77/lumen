'use client';
import { clockOpts, dateLocale } from '@/lib/format';
import { X as XClose } from 'lucide-react';
// 🌟 Modes (phase W): kids mode (parent PIN) with bedtime stories, simple mode for elders, and
// exam-day mode (countdown, checklist, revision sheet, breathing). ?tab=kids|stories|simple|exam.
// In kids mode only the stories and "leave kids mode" are here.
import { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useSite } from '@/lib/site';
import { Markdown } from '@/lib/markdown';
import { canSpeak, speak, stopSpeaking } from '@/lib/voice';
import { specialMode, untilText } from '@/lib/special';
import { Button, Logo, Splash } from '@/components/ui';

const card = 'rounded-xl border border-line bg-surface-2 p-4';
const input = 'w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm dark:border-stone-700 dark:bg-stone-950';
const LANGS = [['en', 'English'], ['bn', 'বাংলা'], ['hi', 'हिन्दी']];
const MODE_NAME = { off: 'No special mode', kids: '🧸 Kids mode', elderly: '👵 Simple mode', exam: '📝 Exam-day mode' };

function useStatus() {
  const [status, setStatus] = useState(null);
  const reload = useCallback(() => api('/api/special').then(setStatus).catch(() => {}), []);
  useEffect(() => { reload(); }, [reload]);
  return [status, setStatus, reload];
}

// ---------------------------------------------------------------------------------------------

function KidsTab({ status, onChanged }) {
  const [pin, setPin] = useState('');
  const [again, setAgain] = useState('');
  const [usePassword, setUsePassword] = useState(false);
  const [password, setPassword] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const on = status.mode === 'kids';
  async function start(e) {
    e.preventDefault();
    if (pin !== again) { setMsg('The two PINs are different.'); return; }
    setBusy(true); setMsg('');
    try { onChanged(await api('/api/special/kids', { method: 'POST', body: { pin } })); setPin(''); setAgain(''); } catch (err) { setMsg(err.message); } finally { setBusy(false); }
  }
  async function exit(e) {
    e.preventDefault();
    setBusy(true); setMsg('');
    try { onChanged(await api('/api/special/kids/exit', { method: 'POST', body: usePassword ? { password } : { pin } })); setPin(''); setPassword(''); } catch (err) { setMsg(err.message); } finally { setBusy(false); }
  }
  if (on && status.kidsBy === 'guardian') {
    return <section aria-label="Kids mode" className={card}><p>🧸 Your parent or teacher switched on kids mode. Only they can switch it off (Settings → Family & class).</p></section>;
  }
  return (
    <section aria-label="Kids mode" className={`${card} space-y-3`}>
      {on ? (
        <form onSubmit={exit} className="space-y-2">
          <h2 className="font-semibold">🔒 Leave kids mode (grown-ups)</h2>
          {usePassword
            ? <input aria-label="Account password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className={input} placeholder="Account password" />
            : <input aria-label="Parent PIN" type="password" inputMode="numeric" autoComplete="off" maxLength={6} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} className={`${input} w-40 tracking-widest`} placeholder="PIN" />}
          <div className="flex items-center gap-3">
            <Button type="submit" disabled={busy}>Leave kids mode</Button>
            <button type="button" className="text-xs underline" onClick={() => { setUsePassword(!usePassword); setMsg(''); }}>{usePassword ? 'Use the PIN' : 'Forgot the PIN? Use the account password'}</button>
          </div>
        </form>
      ) : (
        <form onSubmit={start} className="space-y-2">
          <h2 className="font-semibold">🧸 Kids mode</h2>
          <ul className="list-disc pl-5 text-sm">
            <li>Answers are always child-safe, simple and kind (the kids filter).</li>
            <li>Settings, group rooms, community and developer tools are locked.</li>
            <li>Bedtime stories, read aloud.</li>
            <li>A grown-up needs the PIN (or the account password) to leave.</li>
          </ul>
          <div className="flex flex-wrap gap-2">
            <input aria-label="Choose a PIN" type="password" inputMode="numeric" autoComplete="new-password" minLength={4} maxLength={6} required value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} className={`${input} w-40 tracking-widest`} placeholder="4-6 digit PIN" />
            <input aria-label="PIN again" type="password" inputMode="numeric" autoComplete="new-password" minLength={4} maxLength={6} required value={again} onChange={(e) => setAgain(e.target.value.replace(/\D/g, ''))} className={`${input} w-40 tracking-widest`} placeholder="PIN again" />
          </div>
          <Button type="submit" disabled={busy}>Start kids mode</Button>
          {status.managed && <p className="text-xs text-stone-500">Your parent or teacher can also switch it on for you.</p>}
        </form>
      )}
      {msg && <p role="alert" className="text-sm text-red-600">{msg}</p>}
    </section>
  );
}

function StoriesTab() {
  const [f, setF] = useState({ about: '', name: '', language: 'en', minutes: 5 });
  const [story, setStory] = useState(null);
  const [list, setList] = useState([]);
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState(false);
  const [msg, setMsg] = useState('');
  useEffect(() => { api('/api/special/stories').then((r) => setList(r.stories)).catch(() => {}); return () => stopSpeaking(); }, []);
  async function make(e) {
    e.preventDefault();
    setBusy(true); setMsg('');
    try { const r = await api('/api/special/stories', { method: 'POST', body: { ...f, minutes: Number(f.minutes) } }); setStory(r.story); setList((l) => [r.story, ...l]); } catch (err) { setMsg(err.message); } finally { setBusy(false); }
  }
  function read(s) {
    if (reading) { stopSpeaking(); setReading(false); return; }
    setReading(speak(`${s.title}.\n\n${s.text}`, { lang: { bn: 'bn-IN', hi: 'hi-IN', en: 'en-IN' }[s.language], rate: 0.9, onEnd: () => setReading(false) }));
  }
  async function remove(s) {
    try { await api(`/api/special/stories/${s.id}`, { method: 'DELETE' }); setList((l) => l.filter((x) => x.id !== s.id)); if (story?.id === s.id) setStory(null); } catch (err) { setMsg(err.message); }
  }
  return (
    <div className="space-y-3">
      <form onSubmit={make} aria-label="Make a bedtime story" className={`${card} space-y-2`}>
        <h2 className="font-semibold">🌙 A bedtime story</h2>
        <input aria-label="What is it about" required minLength={3} maxLength={200} value={f.about} onChange={(e) => setF({ ...f, about: e.target.value })} placeholder="About… e.g. a little elephant who is afraid of the dark" className={input} />
        <div className="flex flex-wrap gap-2">
          <input aria-label="Child's name" maxLength={40} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Child's name (optional)" className={`${input} w-48`} />
          <select aria-label="Story language" value={f.language} onChange={(e) => setF({ ...f, language: e.target.value })} className={`${input} w-32`}>{LANGS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
          <select aria-label="Story length" value={f.minutes} onChange={(e) => setF({ ...f, minutes: e.target.value })} className={`${input} w-36`}><option value={3}>3 minutes</option><option value={5}>5 minutes</option><option value={8}>8 minutes</option></select>
        </div>
        <Button type="submit" disabled={busy}>{busy ? 'Writing a gentle story…' : '✨ Make the story'}</Button>
        {msg && <p role="alert" className="text-sm text-red-600">{msg}</p>}
      </form>
      {story && (
        <article aria-label="Story" className={`${card} space-y-2`}>
          <div className="flex items-center gap-2"><h2 className="text-lg font-semibold">{story.title}</h2>
            {canSpeak() && <Button variant="outline" className="ml-auto" onClick={() => read(story)}>{reading ? '⏹ Stop' : '🔊 Read aloud'}</Button>}</div>
          <div className="space-y-3 text-[1.05rem] leading-relaxed">{story.text.split(/\n\s*\n/).map((p, i) => <p key={i}>{p}</p>)}</div>
        </article>
      )}
      {list.length > 0 && (
        <section aria-label="My stories" className={card}>
          <h2 className="mb-1 font-semibold">📚 My stories</h2>
          <ul className="space-y-1 text-sm">{list.map((s) => (
            <li key={s.id} className="flex items-center gap-2">
              <button type="button" className="min-w-0 flex-1 truncate text-left underline" onClick={() => { stopSpeaking(); setReading(false); setStory(s); }}>{s.title}</button>
              <span className="text-xs text-stone-500">{s.minutes} min</span>
              <button type="button" className="text-xs text-red-600" aria-label={`Delete ${s.title}`} onClick={() => remove(s)}><XClose aria-hidden className="h-4 w-4" /></button>
            </li>
          ))}</ul>
        </section>
      )}
    </div>
  );
}

function SimpleTab({ status, onChanged }) {
  const [msg, setMsg] = useState('');
  const on = status.mode === 'elderly';
  async function go(path) {
    setMsg('');
    try { onChanged(await api(`/api/special/${path}`, { method: 'POST' })); } catch (err) { setMsg(err.message); }
  }
  return (
    <section aria-label="Simple mode" className={`${card} space-y-3`}>
      <h2 className="font-semibold">👵 Simple mode (for elders)</h2>
      <ul className="list-disc pl-5 text-sm">
        <li>Bigger text and bigger buttons.</li>
        <li>A big “🎤 Tap and speak” button; replies are read aloud.</li>
        <li>Fewer buttons on screen.</li>
        <li>Short, step-by-step answers, and a clear warning about OTP / KYC / lottery scams.</li>
      </ul>
      {on ? <Button variant="outline" onClick={() => go('stop')}>Switch off simple mode</Button> : <Button onClick={() => go('elderly')}>Start simple mode</Button>}
      {msg && <p role="alert" className="text-sm text-red-600">{msg}</p>}
    </section>
  );
}

function Breathe() {
  const [phase, setPhase] = useState(null); // in | hold | out
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (!phase) return undefined;
    const next = { in: ['hold', 4000], hold: ['out', 7000], out: ['in', 8000] }[phase];
    const id = setTimeout(() => {
      if (phase === 'out') {
        if (round >= 3) { setPhase(null); setRound(0); return; }
        setRound((r) => r + 1);
      }
      setPhase(next[0]);
    }, next[1]);
    return () => clearTimeout(id);
  }, [phase, round]);
  const scale = phase === 'in' || phase === 'hold' ? 'scale-100' : 'scale-50';
  return (
    <section id="breathe" aria-label="Breathe" className={`${card} space-y-2 text-center`}>
      <h2 className="font-semibold">🫁 Calm down in one minute</h2>
      <div className="mx-auto grid h-40 w-40 place-items-center">
        <div className={`grid h-36 w-36 place-items-center rounded-full bg-sky-200 transition-transform ease-in-out dark:bg-sky-800 ${phase ? scale : 'scale-75'}`} style={{ transitionDuration: phase === 'in' ? '4s' : phase === 'out' ? '8s' : '0.3s' }}>
          <span className="text-sm font-medium">{phase === 'in' ? 'Breathe in… 4' : phase === 'hold' ? 'Hold… 7' : phase === 'out' ? 'Breathe out… 8' : 'Ready'}</span>
        </div>
      </div>
      {phase ? <p className="text-xs text-stone-500">Round {round + 1} of 4</p> : <Button variant="outline" onClick={() => { setRound(0); setPhase('in'); }}>Start (4 rounds)</Button>}
    </section>
  );
}

function ExamTab({ status, onChanged, setStatus }) {
  const [f, setF] = useState({ name: '', subject: '', start: '', minutes: 180, leave: '', topics: '', language: 'en' });
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState('');
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 15_000); return () => clearInterval(id); }, []);
  const on = status.mode === 'exam';
  const exam = status.exam;
  async function plan(e) {
    e.preventDefault();
    setBusy('plan'); setMsg('');
    try {
      onChanged(await api('/api/special/exam', { method: 'POST', body: {
        name: f.name, subject: f.subject, startsAt: new Date(f.start).toISOString(), minutes: Number(f.minutes),
        leaveAt: f.leave ? new Date(f.leave).toISOString() : null, topics: f.topics.split(',').map((x) => x.trim()).filter(Boolean), language: f.language,
      } }));
    } catch (err) { setMsg(err.message); } finally { setBusy(''); }
  }
  async function tick(i, done) {
    setStatus((s) => ({ ...s, exam: { ...s.exam, checklist: s.exam.checklist.map((c, j) => (j === i ? { ...c, done } : c)) } }));
    try { const r = await api(`/api/special/exam/checklist/${i}`, { method: 'PATCH', body: { done } }); setStatus((s) => ({ ...s, exam: r.exam })); } catch (err) { setMsg(err.message); }
  }
  async function sheet() {
    setBusy('sheet'); setMsg('');
    try { const r = await api('/api/special/exam/sheet', { method: 'POST' }); setStatus((s) => ({ ...s, exam: r.exam })); } catch (err) { setMsg(err.message); } finally { setBusy(''); }
  }
  async function stop() {
    try { onChanged(await api('/api/special/stop', { method: 'POST' })); } catch (err) { setMsg(err.message); }
  }
  if (!on || !exam) {
    return (
      <form onSubmit={plan} aria-label="Plan exam day" className={`${card} space-y-2`}>
        <h2 className="font-semibold">📝 Exam-day mode</h2>
        <p className="text-sm text-stone-600 dark:text-stone-400">A countdown, a checklist, a one-page revision sheet, a reminder an hour before (and when to leave), short revision answers, and chat paused while the exam is on.</p>
        <div className="grid gap-2 sm:grid-cols-2">
          <input aria-label="Exam name" required minLength={2} maxLength={100} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Exam, e.g. WBCHSE Physics" className={input} />
          <input aria-label="Subject" maxLength={100} value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} placeholder="Subject (optional)" className={input} />
          <label className="text-sm">Starts at<input aria-label="Starts at" type="datetime-local" required value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} className={input} /></label>
          <label className="text-sm">Length<select aria-label="Length" value={f.minutes} onChange={(e) => setF({ ...f, minutes: e.target.value })} className={input}>{[60, 90, 120, 180, 210].map((m) => <option key={m} value={m}>{m / 60} hours</option>)}</select></label>
          <label className="text-sm">Leave home at (optional)<input aria-label="Leave at" type="datetime-local" value={f.leave} onChange={(e) => setF({ ...f, leave: e.target.value })} className={input} /></label>
          <label className="text-sm">Language<select aria-label="Exam language" value={f.language} onChange={(e) => setF({ ...f, language: e.target.value })} className={input}>{LANGS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
        </div>
        <input aria-label="Topics" maxLength={600} value={f.topics} onChange={(e) => setF({ ...f, topics: e.target.value })} placeholder="Topics to revise, separated by commas (optional)" className={input} />
        <Button type="submit" disabled={busy === 'plan'}>Start exam-day mode</Button>
        {msg && <p role="alert" className="text-sm text-red-600">{msg}</p>}
      </form>
    );
  }
  const start = new Date(exam.startsAt).getTime();
  const done = exam.checklist.filter((c) => c.done).length;
  return (
    <div className="space-y-3">
      <section aria-label="Countdown" className={`${card} text-center`}>
        <p className="text-sm text-stone-500">{exam.name}{exam.subject ? ` · ${exam.subject}` : ''}</p>
        <p className="text-3xl font-bold">{now < start ? `in ${untilText(start - now)}` : 'On now. All the best!'}</p>
        <p className="text-xs text-stone-500">{new Date(exam.startsAt).toLocaleString(dateLocale(), clockOpts({ weekday: 'short', hour: 'numeric', minute: '2-digit' }))}{exam.leaveAt ? ` · leave at ${new Date(exam.leaveAt).toLocaleTimeString(dateLocale(), clockOpts({ hour: 'numeric', minute: '2-digit' }))}` : ''}</p>
      </section>
      <section aria-label="Checklist" className={card}>
        <h2 className="mb-1 font-semibold">✅ Checklist ({done}/{exam.checklist.length})</h2>
        <ul className="space-y-1">{exam.checklist.map((c, i) => (
          <li key={i}><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={c.done} onChange={(e) => tick(i, e.target.checked)} />
            <span className={c.done ? 'text-stone-400 line-through' : ''}>{c.text}</span></label></li>
        ))}</ul>
      </section>
      <section id="sheet" aria-label="Revision sheet" className={card}>
        <div className="mb-1 flex items-center gap-2"><h2 className="font-semibold">🧾 One-page revision sheet</h2>
          <Button variant="outline" className="ml-auto" disabled={busy === 'sheet'} onClick={sheet}>{busy === 'sheet' ? 'Making it…' : exam.sheet ? 'Make it again' : 'Make my sheet'}</Button></div>
        {exam.sheet ? <Markdown text={exam.sheet.text} /> : <p className="text-sm text-stone-500">Key points, formulas, common mistakes and a quick self-check{exam.topics.length ? ` for ${exam.topics.join(', ')}` : ''}. Uses one message.</p>}
      </section>
      <Breathe />
      <Button variant="outline" onClick={stop}>Switch off exam-day mode</Button>
      {msg && <p role="alert" className="text-sm text-red-600">{msg}</p>}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------

const TABS = [['modes', '🌟 Modes', null], ['kids', '🧸 Kids', 'kids_mode'], ['stories', '🌙 Stories', 'bedtime_stories'], ['simple', '👵 Simple', 'simple_mode'], ['exam', '📝 Exam day', 'exam_day']];

function ModesPage() {
  const { user, setUser } = useAuth();
  const { feature } = useSite();
  const router = useRouter();
  const params = useSearchParams();
  const [status, setStatus] = useStatus();
  useEffect(() => { if (user === null) router.replace('/login'); }, [user, router]);
  if (!user || !status) return <Splash />;
  const kids = specialMode(user.settings) === 'kids';
  const tabs = TABS.filter(([t, , f]) => (!f || feature(f)) && (!kids || t === 'kids' || t === 'stories'));
  const tab = tabs.some(([t]) => t === params.get('tab')) ? params.get('tab') : tabs[0][0];
  const onChanged = (r) => { setUser(r.user); setStatus(r.special); };
  return (
    <div className="mx-auto max-w-3xl px-4 py-6">
      <div className="mb-4 flex items-center gap-3">
        <Link href="/"><Logo /></Link>
        <span className="text-stone-400">/</span>
        <h1 className="text-lg font-semibold">🌟 Modes</h1>
        <Link href="/" className="ml-auto text-sm text-lumen-700 hover:underline dark:text-lumen-300">← Back to chats</Link>
      </div>
      <p aria-label="Current mode" className="mb-3 text-sm">Now: <b>{MODE_NAME[status.mode]}</b></p>
      <div role="tablist" aria-label="Modes" className="mb-4 flex gap-1 overflow-x-auto border-b border-stone-200 dark:border-stone-800">
        {tabs.map(([t, label]) => (
          <button key={t} role="tab" type="button" aria-selected={tab === t} onClick={() => router.replace(`/modes?tab=${t}`)}
            className={`shrink-0 rounded-t-lg px-3 py-2 text-sm ${tab === t ? 'border-b-2 border-lumen-500 font-medium' : 'text-stone-500'}`}>{label}</button>
        ))}
      </div>
      <div role="tabpanel">
        {tab === 'modes' && (
          <div className="grid gap-3 sm:grid-cols-3">
            {[['kids', '🧸 Kids mode', 'Child-safe answers, locked settings, bedtime stories; a parent PIN to leave.'], ['simple', '👵 Simple mode', 'Big text and buttons, tap-and-speak, replies read aloud, scam warnings.'], ['exam', '📝 Exam day', 'Countdown, checklist, revision sheet, calm breathing; chat paused during the exam.']]
              .filter(([t]) => tabs.some(([x]) => x === t)).map(([t, title, text]) => (
                <button key={t} type="button" onClick={() => router.replace(`/modes?tab=${t}`)} className={`${card} text-left hover:border-lumen-400`}>
                  <p className="font-semibold">{title}</p><p className="text-sm text-stone-600 dark:text-stone-400">{text}</p>
                </button>
              ))}
          </div>
        )}
        {tab === 'kids' && <KidsTab status={status} onChanged={onChanged} />}
        {tab === 'stories' && <StoriesTab />}
        {tab === 'simple' && <SimpleTab status={status} onChanged={onChanged} />}
        {tab === 'exam' && <ExamTab status={status} onChanged={onChanged} setStatus={setStatus} />}
      </div>
    </div>
  );
}

export default function Page() {
  return <Suspense fallback={<Splash />}><ModesPage /></Suspense>;
}
