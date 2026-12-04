'use client';
import { clockOpts, dateLocale } from '@/lib/format';
import { Accessibility, ArrowRight, Baby, BookOpen, GraduationCap, Lock, Mic, Moon, ShieldCheck, Type, Volume2, X as XClose } from 'lucide-react';
// 🌟 Modes (phase W): kids mode (parent PIN) with bedtime stories, simple mode for elders, and
// exam-day mode (countdown, checklist, revision sheet, breathing). ?tab=kids|stories|simple|exam.
// In kids mode only the stories and "leave kids mode" are here.
// Each tab: the switch or form on the left, a preview of what changes (or what you made) on the right.
import { Suspense, useCallback, useEffect, useState } from 'react';
import FeatureShell from '@/components/FeatureShell';
import { useRouter, useSearchParams } from 'next/navigation';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useSite } from '@/lib/site';
import { Markdown } from '@/lib/markdown';
import { canSpeak, speak, stopSpeaking } from '@/lib/voice';
import { KID_STARTERS, SIMPLE_STARTERS, specialMode, untilText } from '@/lib/special';
import { Button, Splash, cn } from '@/components/ui';
import { ExampleCard, Examples, Panel, PromptChips, SectionHead, StageEmpty, ToolLayout, field, fieldLabel, muted, tile } from '@/components/ToolKit';

const box = 'rounded-2xl border border-line bg-surface-2 p-5 shadow-xs';
const LANGS = [['en', 'English'], ['bn', 'বাংলা'], ['hi', 'हिन्दी']];
const MODE_NAME = { off: 'No special mode', kids: '🧸 Kids mode', elderly: '👵 Simple mode', exam: '📝 Exam-day mode' };

function useStatus() {
  const [status, setStatus] = useState(null);
  const reload = useCallback(() => api('/api/special').then(setStatus).catch(() => {}), []);
  useEffect(() => { reload(); }, [reload]);
  return [status, setStatus, reload];
}

// What a mode changes, as a grid of small cards with icons. points: [[Icon, title, text]].
function WhatChanges({ label, title, points }) {
  return (
    <section aria-label={label}>
      <SectionHead title={title} />
      <ul className="grid gap-3 sm:grid-cols-2">
        {points.map(([Icon, t, text]) => (
          <li key={t} className={tile}>
            <span aria-hidden className="grid h-9 w-9 place-items-center rounded-xl bg-lumen-500/10 text-lumen-600 dark:text-lumen-400"><Icon className="h-[18px] w-[18px]" /></span>
            <p className="mt-3 font-medium text-ink">{t}</p>
            <p className="mt-1 text-sm text-ink-2">{text}</p>
          </li>
        ))}
      </ul>
    </section>
  );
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
  const controls = on && status.kidsBy === 'guardian' ? (
    <section aria-label="Kids mode" className={box}><p className="text-sm text-ink-2">🧸 Your parent or teacher switched on kids mode. Only they can switch it off (Settings → Family & class).</p></section>
  ) : (
    <section aria-label="Kids mode" className={box}>
      {on ? (
        <form onSubmit={exit} className="space-y-3">
          <h2 className="flex items-center gap-2 font-semibold text-ink"><Lock aria-hidden className="h-4 w-4 text-lumen-600 dark:text-lumen-400" />Leave kids mode (grown-ups)</h2>
          {usePassword
            ? <input aria-label="Account password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className={field} placeholder="Account password" />
            : <input aria-label="Parent PIN" type="password" inputMode="numeric" autoComplete="off" maxLength={6} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} className={`${field} tracking-widest`} placeholder="PIN" />}
          <Button type="submit" className="w-full" disabled={busy}>Leave kids mode</Button>
          <button type="button" className="text-xs text-ink-2 underline" onClick={() => { setUsePassword(!usePassword); setMsg(''); }}>{usePassword ? 'Use the PIN' : 'Forgot the PIN? Use the account password'}</button>
        </form>
      ) : (
        <form onSubmit={start} className="space-y-3">
          <h2 className="flex items-center gap-2 font-semibold text-ink"><Baby aria-hidden className="h-4 w-4 text-lumen-600 dark:text-lumen-400" />Kids mode</h2>
          <p className="text-sm text-ink-2">Pick a PIN only a grown-up knows. It is needed to leave kids mode.</p>
          <div className="grid grid-cols-2 gap-2">
            <input aria-label="Choose a PIN" type="password" inputMode="numeric" autoComplete="new-password" minLength={4} maxLength={6} required value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} className={`${field} tracking-widest`} placeholder="4-6 digit PIN" />
            <input aria-label="PIN again" type="password" inputMode="numeric" autoComplete="new-password" minLength={4} maxLength={6} required value={again} onChange={(e) => setAgain(e.target.value.replace(/\D/g, ''))} className={`${field} tracking-widest`} placeholder="PIN again" />
          </div>
          <Button type="submit" className="w-full" disabled={busy}>Start kids mode</Button>
          {status.managed && <p className={muted}>Your parent or teacher can also switch it on for you.</p>}
        </form>
      )}
      {msg && <p role="alert" className="mt-3 text-sm text-danger">{msg}</p>}
    </section>
  );
  return (
    <ToolLayout controls={controls}>
      <WhatChanges label="What changes for your child" title={on ? 'On now' : 'What changes'} points={[
        [ShieldCheck, 'Child-safe answers', 'Every reply goes through the kids filter: simple, kind and safe.'],
        [Lock, 'Grown-up things locked', 'Settings, group rooms, community and developer tools are hidden.'],
        [Moon, 'Bedtime stories', 'A short story about anything, read aloud in English, Bengali or Hindi.'],
        [Baby, 'A PIN to leave', 'Only a grown-up with the PIN (or the account password) can switch it off.'],
      ]} />
      <Examples title="Starters your child sees" note="Shown on the chat screen in kids mode.">
        <ul className="flex flex-wrap gap-2">{KID_STARTERS.map((s) => <li key={s} className="rounded-full border border-dashed border-line-strong bg-surface-2/60 px-3.5 py-1.5 text-sm text-ink-2">{s}</li>)}</ul>
      </Examples>
    </ToolLayout>
  );
}

const STORY_IDEAS = ['a little elephant who is afraid of the dark', 'a kite that wanted to touch the moon', 'a cat who runs a sweet shop in Kolkata', 'two friends who find a magic mango tree'];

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
  const controls = (
    <Panel as="form" onSubmit={make} aria-label="Make a bedtime story" title="A bedtime story" Icon={Moon}>
      <div className="space-y-3">
        <input aria-label="What is it about" required minLength={3} maxLength={200} value={f.about} onChange={(e) => setF({ ...f, about: e.target.value })} placeholder="About… e.g. a little elephant who is afraid of the dark" className={field} />
        <PromptChips prompts={STORY_IDEAS} onPick={(about) => setF((cur) => ({ ...cur, about }))} />
        <input aria-label="Child's name" maxLength={40} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Child's name (optional)" className={field} />
        <div className="grid grid-cols-2 gap-2">
          <select aria-label="Story language" value={f.language} onChange={(e) => setF({ ...f, language: e.target.value })} className={field}>{LANGS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
          <select aria-label="Story length" value={f.minutes} onChange={(e) => setF({ ...f, minutes: e.target.value })} className={field}><option value={3}>3 minutes</option><option value={5}>5 minutes</option><option value={8}>8 minutes</option></select>
        </div>
        <Button type="submit" className="w-full" disabled={busy}>{busy ? 'Writing a gentle story…' : '✨ Make the story'}</Button>
        {msg && <p role="alert" className="text-sm text-danger">{msg}</p>}
      </div>
    </Panel>
  );
  return (
    <ToolLayout controls={controls}>
      {story ? (
        <article aria-label="Story" className={cn(box, 'space-y-4 sm:p-8')}>
          <div className="flex flex-wrap items-center gap-2"><h2 className="text-xl font-semibold tracking-[-0.015em] text-ink">{story.title}</h2>
            {canSpeak() && <Button variant="outline" className="ml-auto" onClick={() => read(story)}>{reading ? '⏹ Stop' : <><Volume2 aria-hidden className="mr-1.5 h-4 w-4" />Read aloud</>}</Button>}</div>
          <div className="max-w-2xl space-y-4 font-serif text-[1.1rem] leading-relaxed text-ink-2">{story.text.split(/\n\s*\n/).map((p, i) => <p key={i}>{p}</p>)}</div>
        </article>
      ) : <StageEmpty Icon={Moon} title="Tonight's story, about anything." body="Say what it should be about, add your child's name if you like, and pick 3, 5 or 8 minutes. Lumen writes a gentle story and can read it aloud." />}
      {list.length > 0 && (
        <section aria-label="My stories" className={box}>
          <SectionHead title="My stories" count={list.length} />
          <ul className="divide-y divide-line text-sm">{list.map((s) => (
            <li key={s.id} className="flex items-center gap-2 py-2">
              <BookOpen aria-hidden className="h-4 w-4 shrink-0 text-ink-3" />
              <button type="button" className="min-w-0 flex-1 truncate text-left text-ink hover:underline" onClick={() => { stopSpeaking(); setReading(false); setStory(s); }}>{s.title}</button>
              <span className={muted}>{s.minutes} min</span>
              <button type="button" className="grid h-7 w-7 place-items-center rounded-lg text-ink-3 hover:bg-danger/10 hover:text-danger" aria-label={`Delete ${s.title}`} onClick={() => remove(s)}><XClose aria-hidden className="h-4 w-4" /></button>
            </li>
          ))}</ul>
        </section>
      )}
      {!story && list.length === 0 && (
        <Examples title="How a story begins" note="Each story is new, written for your child.">
          <ExampleCard className="max-w-2xl font-serif text-[1.05rem] leading-relaxed text-ink-2">
            <p className="font-sans font-semibold text-ink">The Kite Who Wanted the Moon</p>
            <p className="mt-2">On the roof of a yellow house in a busy little town lived a red paper kite. Every evening, when the sky turned orange, the kite looked up at the moon and sighed…</p>
          </ExampleCard>
        </Examples>
      )}
    </ToolLayout>
  );
}

function SimpleTab({ status, onChanged }) {
  const [msg, setMsg] = useState('');
  const on = status.mode === 'elderly';
  async function go(path) {
    setMsg('');
    try { onChanged(await api(`/api/special/${path}`, { method: 'POST' })); } catch (err) { setMsg(err.message); }
  }
  const controls = (
    <section aria-label="Simple mode" className={box}>
      <h2 className="flex items-center gap-2 font-semibold text-ink"><Accessibility aria-hidden className="h-4 w-4 text-lumen-600 dark:text-lumen-400" />Simple mode (for elders)</h2>
      <p className="mt-2 text-sm text-ink-2">Lumen becomes easier to see, easier to tap and easier to talk to. Switch it off again any time from here.</p>
      <div className="mt-4">{on ? <Button variant="outline" className="w-full" onClick={() => go('stop')}>Switch off simple mode</Button> : <Button className="w-full" onClick={() => go('elderly')}>Start simple mode</Button>}</div>
      {msg && <p role="alert" className="mt-3 text-sm text-danger">{msg}</p>}
    </section>
  );
  return (
    <ToolLayout controls={controls}>
      <WhatChanges label="What changes on screen" title={on ? 'On now' : 'What changes'} points={[
        [Type, 'Bigger text and buttons', 'Everything is larger, with more room around each button.'],
        [Mic, 'Tap and speak', 'One big button to talk instead of typing; replies are read aloud.'],
        [Accessibility, 'Fewer buttons', 'Only what is needed is on screen, so nothing gets pressed by mistake.'],
        [ShieldCheck, 'Scam warnings', 'Short, step-by-step answers, and a clear warning about OTP, KYC and lottery scams.'],
      ]} />
      <Examples title="Starters on the chat screen" note="Tap one to ask it.">
        <ul className="grid gap-2 sm:grid-cols-2">{SIMPLE_STARTERS.map((s) => <li key={s}><ExampleCard className="text-base text-ink">{s}</ExampleCard></li>)}</ul>
      </Examples>
    </ToolLayout>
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
    <section id="breathe" aria-label="Breathe" className={cn(box, 'space-y-3 text-center')}>
      <h2 className="font-semibold text-ink">🫁 Calm down in one minute</h2>
      <div className="mx-auto grid h-44 w-44 place-items-center">
        <div className={`grid h-40 w-40 place-items-center rounded-full bg-info/25 transition-transform ease-in-out ${phase ? scale : 'scale-75'}`} style={{ transitionDuration: phase === 'in' ? '4s' : phase === 'out' ? '8s' : '0.3s' }}>
          <span className="text-sm font-medium text-ink">{phase === 'in' ? 'Breathe in… 4' : phase === 'hold' ? 'Hold… 7' : phase === 'out' ? 'Breathe out… 8' : 'Ready'}</span>
        </div>
      </div>
      {phase ? <p className={muted}>Round {round + 1} of 4</p> : <Button variant="outline" onClick={() => { setRound(0); setPhase('in'); }}>Start (4 rounds)</Button>}
    </section>
  );
}

const SAMPLE_CHECKS = ['Admit card / hall ticket', 'Photo ID', 'Two blue or black pens, pencil, eraser, sharpener', 'Water bottle'];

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
    const controls = (
      <Panel as="form" onSubmit={plan} aria-label="Plan exam day" title="Exam-day mode" Icon={GraduationCap}>
        <div className="space-y-3">
          <input aria-label="Exam name" required minLength={2} maxLength={100} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Exam, e.g. WBCHSE Physics" className={field} />
          <input aria-label="Subject" maxLength={100} value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} placeholder="Subject (optional)" className={field} />
          <label className="block"><span className={fieldLabel}>Starts at</span><input aria-label="Starts at" type="datetime-local" required value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} className={field} /></label>
          <label className="block"><span className={fieldLabel}>Leave home at (optional)</span><input aria-label="Leave at" type="datetime-local" value={f.leave} onChange={(e) => setF({ ...f, leave: e.target.value })} className={field} /></label>
          <div className="grid grid-cols-2 gap-2">
            <label className="block"><span className={fieldLabel}>Length</span><select aria-label="Length" value={f.minutes} onChange={(e) => setF({ ...f, minutes: e.target.value })} className={field}>{[60, 90, 120, 180, 210].map((m) => <option key={m} value={m}>{m / 60} hours</option>)}</select></label>
            <label className="block"><span className={fieldLabel}>Language</span><select aria-label="Exam language" value={f.language} onChange={(e) => setF({ ...f, language: e.target.value })} className={field}>{LANGS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
          </div>
          <input aria-label="Topics" maxLength={600} value={f.topics} onChange={(e) => setF({ ...f, topics: e.target.value })} placeholder="Topics to revise, separated by commas (optional)" className={field} />
          <Button type="submit" className="w-full" disabled={busy === 'plan'}>Start exam-day mode</Button>
          {msg && <p role="alert" className="text-sm text-danger">{msg}</p>}
        </div>
      </Panel>
    );
    return (
      <ToolLayout controls={controls}>
        <StageEmpty Icon={GraduationCap} title="Walk in calm on exam day." body="A countdown, a checklist, a one-page revision sheet, a reminder an hour before (and when to leave), short revision answers, and chat paused while the exam is on." />
        <Examples title="What you get on the day" note="Your list and sheet are made for your exam.">
          <div className="grid gap-3 sm:grid-cols-2">
            <ExampleCard><p className="text-xs text-ink-3">WBCHSE Physics</p><p className="tabular mt-1 text-3xl font-semibold tracking-[-0.03em] text-ink">in 2 h 5 min</p><p className={muted}>Leave at 9:00 am</p></ExampleCard>
            <ExampleCard><p className="font-medium text-ink">Before you leave (1/7)</p><ul className="mt-1.5 space-y-1 text-ink-2">{SAMPLE_CHECKS.map((c, i) => <li key={c} className={i === 0 ? 'text-ink-3 line-through' : ''}>☐ {c}</li>)}</ul></ExampleCard>
          </div>
        </Examples>
      </ToolLayout>
    );
  }
  const start = new Date(exam.startsAt).getTime();
  const done = exam.checklist.filter((c) => c.done).length;
  const controls = (
    <>
      <section aria-label="Countdown" className={cn(box, 'text-center')}>
        <p className="text-sm text-ink-3">{exam.name}{exam.subject ? ` · ${exam.subject}` : ''}</p>
        <p className="tabular mt-1 text-3xl font-semibold tracking-[-0.03em] text-ink">{now < start ? `in ${untilText(start - now)}` : 'On now. All the best!'}</p>
        <p className={cn(muted, 'mt-1')}>{new Date(exam.startsAt).toLocaleString(dateLocale(), clockOpts({ weekday: 'short', hour: 'numeric', minute: '2-digit' }))}{exam.leaveAt ? ` · leave at ${new Date(exam.leaveAt).toLocaleTimeString(dateLocale(), clockOpts({ hour: 'numeric', minute: '2-digit' }))}` : ''}</p>
      </section>
      <section aria-label="Checklist" className={box}>
        <h2 className="mb-2 font-semibold text-ink">✅ Checklist ({done}/{exam.checklist.length})</h2>
        <div className="mb-3 h-1.5 overflow-hidden rounded-full bg-ink/10"><div className="h-full rounded-full bg-success transition-[width]" style={{ width: `${Math.round((done / exam.checklist.length) * 100)}%` }} /></div>
        <ul className="space-y-1.5">{exam.checklist.map((c, i) => (
          <li key={i}><label className="flex items-center gap-2 text-sm"><input type="checkbox" className="accent-lumen-600" checked={c.done} onChange={(e) => tick(i, e.target.checked)} />
            <span className={c.done ? 'text-ink-3 line-through' : 'text-ink'}>{c.text}</span></label></li>
        ))}</ul>
      </section>
      <Button variant="outline" className="w-full" onClick={stop}>Switch off exam-day mode</Button>
      {msg && <p role="alert" className="text-sm text-danger">{msg}</p>}
    </>
  );
  return (
    <ToolLayout controls={controls}>
      <section id="sheet" aria-label="Revision sheet" className={box}>
        <div className="mb-3 flex flex-wrap items-center gap-2"><h2 className="font-semibold text-ink">🧾 One-page revision sheet</h2>
          <Button variant="outline" className="ml-auto" disabled={busy === 'sheet'} onClick={sheet}>{busy === 'sheet' ? 'Making it…' : exam.sheet ? 'Make it again' : 'Make my sheet'}</Button></div>
        {exam.sheet ? <Markdown text={exam.sheet.text} /> : <p className="empty-state compact text-sm">Key points, formulas, common mistakes and a quick self-check{exam.topics.length ? ` for ${exam.topics.join(', ')}` : ''}. Uses one message.</p>}
      </section>
      <Breathe />
    </ToolLayout>
  );
}

// ---------------------------------------------------------------------------------------------

const TABS = [['modes', '🌟 Modes', null], ['kids', '🧸 Kids', 'kids_mode'], ['stories', '🌙 Stories', 'bedtime_stories'], ['simple', '👵 Simple', 'simple_mode'], ['exam', '📝 Exam day', 'exam_day']];
const OVERVIEW = [
  ['kids', Baby, '🧸 Kids mode', 'Child-safe answers, locked settings, bedtime stories; a parent PIN to leave.'],
  ['simple', Accessibility, '👵 Simple mode', 'Big text and buttons, tap-and-speak, replies read aloud, scam warnings.'],
  ['exam', GraduationCap, '📝 Exam day', 'Countdown, checklist, revision sheet, calm breathing; chat paused during the exam.'],
];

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
    <FeatureShell area="modes" tool={['kids', 'stories', 'simple', 'exam']} tabs={tabs} tab={tab} onTab={(t) => router.replace(`/modes?tab=${t}`)} tabsLabel="Modes"
      actions={<p aria-label="Current mode" className="rounded-full border border-line bg-surface-2 px-3 py-1.5 text-sm text-ink-2">Now: <b className="text-ink">{MODE_NAME[status.mode]}</b></p>}>
        {tab === 'modes' && (
          <div className="grid gap-4 md:grid-cols-3">
            {OVERVIEW.filter(([t]) => tabs.some(([x]) => x === t)).map(([t, Icon, title, text]) => (
              <button key={t} type="button" onClick={() => router.replace(`/modes?tab=${t}`)} className={cn(tile, 'group flex min-h-[13rem] flex-col p-6 text-left')}>
                <span aria-hidden className="grid h-11 w-11 place-items-center rounded-xl bg-lumen-500/10 text-lumen-600 dark:text-lumen-400"><Icon className="h-5 w-5" /></span>
                <p className="mt-4 text-lg font-semibold tracking-[-0.015em] text-ink">{title}</p>
                <p className="mt-1.5 text-sm leading-relaxed text-ink-2">{text}</p>
                <span className="mt-auto inline-flex items-center gap-1 pt-4 text-sm font-medium text-lumen-700 dark:text-lumen-300">{status.mode === { kids: 'kids', simple: 'elderly', exam: 'exam' }[t] ? 'On now' : 'Set it up'}<ArrowRight aria-hidden className="h-4 w-4 transition-transform group-hover:translate-x-0.5" /></span>
              </button>
            ))}
          </div>
        )}
        {tab === 'kids' && <KidsTab status={status} onChanged={onChanged} />}
        {tab === 'stories' && <StoriesTab />}
        {tab === 'simple' && <SimpleTab status={status} onChanged={onChanged} />}
        {tab === 'exam' && <ExamTab status={status} onChanged={onChanged} setStatus={setStatus} />}
    </FeatureShell>
  );
}

export default function Page() {
  return <Suspense fallback={<Splash />}><ModesPage /></Suspense>;
}
