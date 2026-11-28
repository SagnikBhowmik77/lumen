'use client';
import { clockOpts, dateLocale } from '@/lib/format';
import { CheckSquare, GraduationCap, Mic, Moon, Smile, Square, Wind, FileText } from 'lucide-react';
// Phase W: the strip above the message box when a special mode is on.
//   Kids: 🧸 kids mode, bedtime stories, how to leave (the parent PIN, on the Modes page).
//   Simple (elders): one big "tap and speak" button (hands-free conversation), replies read aloud.
//   Exam day: the countdown, checklist progress, the revision sheet; "all the best" while it is on.
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { specialMode, untilText } from '@/lib/special';

const link = 'inline-flex h-7 items-center gap-1.5 rounded-full border border-line bg-surface-2 px-3 text-xs font-medium text-ink-2 transition hover:border-line-strong hover:text-ink';

function ExamStrip({ exam }) {
  const [now, setNow] = useState(() => Date.now());
  const [list, setList] = useState(null);
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 20_000); return () => clearInterval(id); }, []);
  useEffect(() => { api('/api/special').then((s) => setList(s.exam?.checklist ?? null)).catch(() => {}); }, [exam.at]);
  const at = new Date(exam.at).getTime();
  const end = new Date(exam.endsAt).getTime();
  if (now >= at) {
    return (
      <div role="status" aria-label="Exam day" className="mx-auto mb-1 flex w-full max-w-3xl flex-wrap items-center gap-2 rounded-xl border border-lumen-500/25 bg-lumen-500/[0.07] px-4 py-2 text-sm text-ink">
        <b className="inline-flex items-center gap-1.5"><GraduationCap aria-hidden className="h-4 w-4 text-lumen-600 dark:text-lumen-400" />{exam.name} is on now. All the best!</b>
        <span className="text-xs">Chat opens again at {new Date(end).toLocaleTimeString(dateLocale(), clockOpts({ hour: 'numeric', minute: '2-digit' }))}.</span>
      </div>
    );
  }
  const done = list?.filter((c) => c.done).length ?? 0;
  return (
    <div role="status" aria-label="Exam day" className="mx-auto mb-1 flex w-full max-w-3xl flex-wrap items-center gap-2 rounded-xl border border-lumen-500/25 bg-lumen-500/[0.07] px-4 py-2 text-sm text-ink">
      <b className="inline-flex items-center gap-1.5"><GraduationCap aria-hidden className="h-4 w-4 text-lumen-600 dark:text-lumen-400" /><span className="tabular">{exam.name} in {untilText(at - now)}</span></b>
      <a href="/modes?tab=exam" className={link}><CheckSquare aria-hidden className="h-3.5 w-3.5" />Checklist {list ? `${done}/${list.length}` : ''}</a>
      <a href="/modes?tab=exam#sheet" className={link}><FileText aria-hidden className="h-3.5 w-3.5" />Revision sheet</a>
      <a href="/modes?tab=exam#breathe" className={link}><Wind aria-hidden className="h-3.5 w-3.5" />Breathe</a>
    </div>
  );
}

export function ModeBanner({ user, handsFree, onSpeak, onStopSpeak }) {
  const mode = specialMode(user.settings);
  if (mode === 'kids') {
    return (
      <div role="status" aria-label="Kids mode" className="mx-auto mb-1 flex w-full max-w-3xl flex-wrap items-center gap-2 rounded-xl border border-lumen-500/25 bg-lumen-500/[0.07] px-4 py-2 text-sm text-ink">
        <b className="inline-flex items-center gap-1.5"><Smile aria-hidden className="h-4 w-4 text-lumen-600 dark:text-lumen-400" />Kids mode</b>
        <a href="/modes?tab=stories" className={link}><Moon aria-hidden className="h-3.5 w-3.5" />Bedtime story</a>
        <a href="/modes?tab=kids" className={`${link} ml-auto`}>Grown-ups: leave kids mode</a>
      </div>
    );
  }
  if (mode === 'elderly') {
    return (
      <div aria-label="Simple mode" className="mx-auto mb-2 flex w-full max-w-3xl items-center gap-3 px-4">
        {handsFree ? (
          <button type="button" onClick={onStopSpeak} className="flex flex-1 items-center justify-center gap-2 rounded-2xl bg-danger px-6 py-4 text-xl font-semibold text-white shadow-sm transition active:scale-[0.98] dark:text-stone-950"><Square aria-hidden className="h-5 w-5 fill-current" />Stop talking</button>
        ) : (
          <button type="button" onClick={onSpeak} className="magnetic flex flex-1 items-center justify-center gap-2 rounded-2xl bg-lumen-500 px-6 py-4 text-xl font-semibold text-stone-950 shadow-sm transition active:scale-[0.98]"><Mic aria-hidden className="h-6 w-6" />Tap and speak</button>
        )}
        <a href="/modes?tab=simple" className="text-sm text-ink-2 underline underline-offset-2 hover:text-ink">Simple mode</a>
      </div>
    );
  }
  if (mode === 'exam') return <ExamStrip exam={user.settings.special.exam} />;
  return null;
}
