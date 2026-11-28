'use client';
// Phase Z1 settings: profile (photo, name, status line), chat layout and replies, number / date / clock
// formats, the new-chat screen (own chips and quick actions), notification topics + quiet hours,
// voice style, and the Indic font. Every choice saves at once (useSave) and shows straight away.
import { useRef, useState } from 'react';
import { Check, Plus, Trash2, Upload } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { imageUrl, uploadImage } from '@/lib/images';
import { clockOpts, dateLocale, numLocale } from '@/lib/format';
import { Avatar, Button, cn } from './ui';
import { useSave } from './AppearancePanels';

// A row of choices (radio group). `name` is the group's accessible name.
export function Choices({ name, value, options, onChange, hint }) {
  const id = `ch-${name.replace(/\W+/g, '-').toLowerCase()}`;
  return (
    <div className="space-y-1.5">
      <p className="text-sm font-medium text-ink" id={id}>{name}</p>
      {hint && <p className="-mt-1 text-xs text-ink-3">{hint}</p>}
      <div role="radiogroup" aria-labelledby={id} className="flex flex-wrap gap-1.5">
        {options.map(([v, label]) => (
          <button key={v} type="button" role="radio" aria-checked={value === v} onClick={() => onChange(v)}
            className={cn('inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-sm transition duration-fast',
              value === v ? 'border-lumen-500 bg-lumen-500/10 font-medium text-ink' : 'border-line bg-surface-1 text-ink-2 hover:border-line-strong hover:text-ink')}>
            {value === v && <Check aria-hidden className="h-3.5 w-3.5 text-lumen-600 dark:text-lumen-400" />}{label}
          </button>
        ))}
      </div>
    </div>
  );
}

const Saved = ({ state }) => (state ? <p role="status" className="text-xs text-ink-3">{state === 'saving' ? 'Saving…' : state === 'saved' ? 'Saved' : state}</p> : null);
const Section = ({ title, children }) => (
  <section className="space-y-4 rounded-xl border border-line p-4">
    <h3 className="text-sm font-semibold">{title}</h3>
    {children}
  </section>
);

// ---------------------------------------------------------------------------------------------
export function ProfilePanel() {
  const { user, setUser } = useAuth();
  const [name, setName] = useState(user.name);
  const [statusLine, setStatusLine] = useState(user.statusLine ?? '');
  const [state, setState] = useState('');
  const [busy, setBusy] = useState(false);
  const picker = useRef(null);
  const patch = async (body) => {
    setState('saving');
    try { const r = await api('/api/me', { method: 'PATCH', body }); setUser(r.user); setState('saved'); } catch (err) { setState(err.message); }
  };
  async function pick(file) {
    if (!file) return;
    setBusy(true);
    try { const up = await uploadImage(file); await patch({ avatar: up.id }); } catch (err) { setState(err.message); } finally { setBusy(false); }
  }
  return (
    <div className="space-y-5">
      <div className="flex items-center gap-4">
        <Avatar name={user.name} src={user.avatarUrl ? imageUrl(user.avatarUrl) : null} size={64} />
        <div className="flex flex-wrap gap-2">
          <input ref={picker} type="file" accept="image/*" className="hidden" aria-label="Choose a profile photo" onChange={(e) => pick(e.target.files?.[0])} />
          <Button variant="secondary" size="sm" loading={busy} onClick={() => picker.current?.click()} className="gap-1.5"><Upload aria-hidden className="h-4 w-4" />{user.avatarUrl ? 'Change photo' : 'Add a photo'}</Button>
          {user.avatarUrl && <Button variant="ghost" size="sm" onClick={() => patch({ avatar: null })} className="gap-1.5"><Trash2 aria-hidden className="h-4 w-4" />Remove photo</Button>}
        </div>
      </div>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); patch({ name: name.trim(), statusLine: statusLine.trim() }); }}>
        <label className="block text-sm"><span className="mb-1.5 block font-medium">Display name</span>
          <input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} className="w-full" required /></label>
        <label className="block text-sm"><span className="mb-1.5 block font-medium">Status line</span>
          <input value={statusLine} maxLength={80} onChange={(e) => setStatusLine(e.target.value)} placeholder="Studying for boards, back at 9" className="w-full" />
          <span className="mt-1 block text-xs text-ink-3">Shown next to your name in group rooms. {80 - statusLine.length} characters left.</span></label>
        <div className="flex items-center gap-3"><Button type="submit">Save profile</Button><Saved state={state} /></div>
      </form>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
const ACTIONS = [['new-temporary', 'Temporary chat'], ['upload-file', 'Chat with a file'], ['web-search', 'Search the web'], ['voice', 'Speak'],
  ['learn', 'Learn'], ['saved', 'Saved'], ['brain', 'Second brain'], ['time', 'Memory and time'], ['life', 'Life tools'], ['india', 'For India']];
export const QUICK_ACTIONS = Object.fromEntries(ACTIONS);

export function ChatPrefsPanel() {
  const { user } = useAuth();
  const { save, state } = useSave();
  const s = user.settings ?? {};
  const c = s.chat ?? {};
  const l = s.locale ?? {};
  const home = s.home ?? { chips: [], actions: [] };
  const [chip, setChip] = useState('');
  const sample = new Date(2026, 2, 12, 16, 30);
  const addChip = () => { const t = chip.trim(); if (t.length < 2 || home.chips.length >= 8) return; save({ home: { chips: [...home.chips, t] } }); setChip(''); };
  return (
    <div className="space-y-5">
      <Section title="How chats look">
        <Choices name="Message style" value={c.layout ?? 'bubbles'} onChange={(v) => save({ chat: { layout: v } })} options={[['bubbles', 'Bubbles'], ['document', 'Document']]} />
        <Choices name="Spacing" value={c.density ?? 'comfortable'} onChange={(v) => save({ chat: { density: v } })} options={[['comfortable', 'Comfortable'], ['compact', 'Compact']]} />
        <Choices name="Sidebar side" value={c.sidebar ?? 'left'} onChange={(v) => save({ chat: { sidebar: v } })} options={[['left', 'Left'], ['right', 'Right']]} hint="On a computer screen; on phones the menu opens from the left." />
        <Choices name="Send with" value={c.sendKey ?? 'enter'} onChange={(v) => save({ chat: { sendKey: v } })}
          options={[['enter', 'Enter (Shift+Enter for a new line)'], ['ctrl-enter', 'Ctrl+Enter (Enter for a new line)']]} />
      </Section>
      <Section title="Replies">
        <Choices name="Default reply length" value={s.replyLength ?? 'medium'} onChange={(v) => save({ replyLength: v })} options={[['short', 'Short'], ['medium', 'Medium'], ['detailed', 'Detailed']]} />
        <Choices name="Model" value={s.modelMode ?? 'smart'} onChange={(v) => save({ modelMode: v })} options={[['smart', 'Careful (better answers)'], ['fast', 'Fast (quicker answers)']]}
          hint="Both are on Google Gemini's free tier and count the same towards your daily messages." />
      </Section>
      <Section title="Numbers, dates and time">
        <Choices name="Number format" value={l.numbers ?? 'indian'} onChange={(v) => save({ locale: { numbers: v } })} options={[['indian', '1,00,000 (lakh, crore)'], ['international', '100,000']]} />
        <Choices name="Clock" value={l.clock ?? '12'} onChange={(v) => save({ locale: { clock: v } })} options={[['12', '12-hour (4:30 pm)'], ['24', '24-hour (16:30)']]} />
        <Choices name="Date format" value={l.date ?? 'dmy'} onChange={(v) => save({ locale: { date: v } })} options={[['dmy', 'Day/month/year'], ['mdy', 'Month/day/year'], ['ymd', 'Year-month-day']]} />
        <p aria-label="Format preview" className="tabular rounded-lg bg-surface-1 px-3 py-2 text-sm text-ink-2">
          {(1250000).toLocaleString(numLocale())} · {sample.toLocaleDateString(dateLocale())} · {sample.toLocaleTimeString(dateLocale(), clockOpts({ hour: 'numeric', minute: '2-digit' }))}
        </p>
      </Section>
      <Section title="New chat screen">
        <div>
          <p className="text-sm font-medium">Your suggestion chips</p>
          <p className="text-xs text-ink-3">Up to 8. With none, Lumen suggests chips from what you use.</p>
          <ul aria-label="Your chips" className="mt-2 space-y-1.5">
            {home.chips.map((t, i) => (
              <li key={t} className="flex items-center gap-2 rounded-lg border border-line bg-surface-1 px-3 py-1.5 text-sm">
                <span className="min-w-0 flex-1 truncate">{t}</span>
                <button type="button" aria-label={`Remove chip ${t}`} onClick={() => save({ home: { chips: home.chips.filter((_, j) => j !== i) } })}
                  className="grid h-7 w-7 place-items-center rounded-md text-ink-3 hover:bg-surface-2 hover:text-danger"><Trash2 aria-hidden className="h-4 w-4" /></button>
              </li>
            ))}
          </ul>
          {home.chips.length < 8 && (
            <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); addChip(); }}>
              <input aria-label="New chip" value={chip} maxLength={120} onChange={(e) => setChip(e.target.value)} placeholder="e.g. Quiz me on today's class" className="flex-1" />
              <Button type="submit" variant="secondary" disabled={chip.trim().length < 2} className="gap-1"><Plus aria-hidden className="h-4 w-4" />Add chip</Button>
            </form>
          )}
        </div>
        <div>
          <p className="text-sm font-medium" id="qa-label">Quick actions</p>
          <p className="text-xs text-ink-3">Buttons under the chips. Pick up to 6.</p>
          <div role="group" aria-labelledby="qa-label" className="mt-2 flex flex-wrap gap-1.5">
            {ACTIONS.map(([id, label]) => {
              const on = home.actions.includes(id);
              return (
                <button key={id} type="button" aria-pressed={on} disabled={!on && home.actions.length >= 6}
                  onClick={() => save({ home: { actions: on ? home.actions.filter((a) => a !== id) : [...home.actions, id] } })}
                  className={cn('inline-flex h-8 items-center gap-1 rounded-full border px-3 text-xs transition disabled:opacity-40',
                    on ? 'border-lumen-500 bg-lumen-500/10 font-medium text-ink' : 'border-line text-ink-2 hover:text-ink')}>
                  {on && <Check aria-hidden className="h-3 w-3" />}{label}
                </button>
              );
            })}
          </div>
        </div>
      </Section>
      <Saved state={state} />
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
const TOPIC_LABELS = [['reminders', 'Reminders', 'Your reminders, habits, medicines, exam days, scheduled prompts'], ['study', 'Study', 'Flashcards that are due'],
  ['rooms', 'Group rooms', 'Daily recaps and class updates'], ['community', 'Community', 'Badges, idea replies, earned messages'], ['updates', 'Updates', 'Announcements, digests, finished podcasts']];

export function NotifyPrefs() {
  const { user } = useAuth();
  const { save, state } = useSave();
  const n = user.settings?.notify ?? {};
  const t = n.topics ?? {};
  const q = n.quiet ?? { enabled: false, from: '23:00', to: '07:00' };
  return (
    <div className="space-y-4">
      <Section title="What to tell me about">
        <div className="divide-y divide-line">
          {TOPIC_LABELS.map(([k, label, hint]) => (
            <label key={k} className="flex cursor-pointer items-start justify-between gap-6 py-2.5">
              <span><span className="block text-sm font-medium">{label}</span><span className="block text-xs text-ink-3">{hint}</span></span>
              <input type="checkbox" aria-label={`${label} notifications`} checked={t[k] !== false} onChange={(e) => save({ notify: { topics: { [k]: e.target.checked } } })} />
            </label>
          ))}
        </div>
        <p className="text-xs text-ink-3">Sign-in alerts, account and safety notices always arrive.</p>
      </Section>
      <Section title="Quiet hours">
        <label className="flex cursor-pointer items-start justify-between gap-6">
          <span><span className="block text-sm font-medium">Don&apos;t buzz my phone at night</span><span className="block text-xs text-ink-3">Notifications still wait in the bell; only pushes are held.</span></span>
          <input type="checkbox" aria-label="Quiet hours" checked={Boolean(q.enabled)} onChange={(e) => save({ notify: { quiet: { enabled: e.target.checked } } })} />
        </label>
        <div className={cn('flex flex-wrap items-center gap-2 text-sm', !q.enabled && 'opacity-50')}>
          From <input type="time" aria-label="Quiet from" value={q.from} disabled={!q.enabled} onChange={(e) => e.target.value && save({ notify: { quiet: { from: e.target.value } } })} className="!w-32" />
          to <input type="time" aria-label="Quiet until" value={q.to} disabled={!q.enabled} onChange={(e) => e.target.value && save({ notify: { quiet: { to: e.target.value } } })} className="!w-32" />
          <span className="text-xs text-ink-3">India time</span>
        </div>
      </Section>
      <Saved state={state} />
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
export function VoicePrefs() {
  const { user } = useAuth();
  const { save, state } = useSave();
  const v = user.settings?.voice ?? {};
  return (
    <div className="space-y-4 rounded-xl border border-line p-4">
      <Choices name="Microphone button" value={v.inputMode ?? 'tap'} onChange={(x) => save({ voice: { inputMode: x } })} options={[['tap', 'Tap to start and stop'], ['hold', 'Hold to talk']]} />
      <Choices name="After I speak" value={v.afterSpeech ?? 'review'} onChange={(x) => save({ voice: { afterSpeech: x } })} options={[['review', 'Let me check the text first'], ['send', 'Send it straight away']]} />
      <Saved state={state} />
    </div>
  );
}

export function IndicFontPrefs() {
  const { user } = useAuth();
  const { save } = useSave();
  const a = user.settings?.appearance ?? {};
  return (
    <div className="space-y-4">
      <Choices name="Bengali and Hindi font" value={a.indicFont ?? 'noto'} onChange={(v) => save({ appearance: { indicFont: v } })}
        options={[['noto', 'Noto Sans (Lumen)'], ['system', "My device's font"]]} />
      <Choices name="Bengali and Hindi letter size" value={a.indicSize ?? 'md'} onChange={(v) => save({ appearance: { indicSize: v } })}
        options={[['sm', 'Small'], ['md', 'Normal'], ['lg', 'Large'], ['xl', 'Extra large']]} hint="Separate from the English text size." />
      <p aria-label="Indic preview" className="rounded-lg bg-surface-1 px-3 py-2">আমি বাংলায় লিখছি · मैं हिन्दी में लिख रहा हूँ · English</p>
    </div>
  );
}
