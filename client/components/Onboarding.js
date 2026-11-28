'use client';
// Three quick choices after sign-up (language, look, memory), shown as a card in the empty chat, never
// a blocking modal. Each choice is saved to the account straight away; "Skip" keeps the defaults.
// Shown once: AuthForm marks a new account with localStorage 'lumen.onboarding' = 'pending'.
import { useEffect, useState } from 'react';
import { Brain, Check, Monitor, Moon, Sun, X } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { applyTheme } from '@/lib/theme';
import { Button, cn } from './ui';
import { confetti } from '@/lib/delight';

const KEY = 'lumen.onboarding';
export const markOnboarding = () => { try { localStorage.setItem(KEY, 'pending'); } catch { /* private mode */ } };

function Choice({ checked, onClick, children, icon: Icon }) {
  return (
    <button type="button" role="radio" aria-checked={checked} onClick={onClick}
      className={cn('flex h-10 items-center justify-center gap-2 rounded-lg border px-3 text-sm transition duration-fast',
        checked ? 'border-lumen-500 bg-lumen-500/10 font-medium text-ink' : 'border-line bg-surface-1 text-ink-2 hover:border-line-strong hover:text-ink')}>
      {Icon && <Icon aria-hidden className="h-4 w-4" />}{children}
      {checked && <Check aria-hidden className="h-3.5 w-3.5 text-lumen-600 dark:text-lumen-400" />}
    </button>
  );
}

export default function Onboarding() {
  const { user, setUser } = useAuth();
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState(0);
  const [error, setError] = useState('');
  useEffect(() => { try { setOpen(localStorage.getItem(KEY) === 'pending'); } catch { /* private mode */ } }, []);
  if (!open || !user) return null;
  const s = user.settings ?? {};
  const done = () => { try { localStorage.removeItem(KEY); } catch { /* ignore */ } setOpen(false); };
  async function save(body) {
    setError('');
    try {
      const r = await api('/api/me/settings', { method: 'PATCH', body });
      setUser(r.user);
      if (body.theme) applyTheme(body.theme);
    } catch (err) { setError(err.message); }
  }

  const steps = [
    {
      title: 'Which language suits you?',
      body: (
        <>
          <p className="text-xs font-medium text-ink-3" id="ob-app">Menus and buttons</p>
          <div role="radiogroup" aria-labelledby="ob-app" className="mt-2 grid grid-cols-3 gap-2">
            {[['en', 'English'], ['bn', 'বাংলা'], ['hi', 'हिन्दी']].map(([v, l]) => <Choice key={v} checked={(s.uiLanguage ?? 'en') === v} onClick={() => save({ uiLanguage: v })}>{l}</Choice>)}
          </div>
          <p className="mt-4 text-xs font-medium text-ink-3" id="ob-reply">Lumen replies in</p>
          <div role="radiogroup" aria-labelledby="ob-reply" className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[['auto', 'Whatever I use'], ['en', 'English'], ['bn', 'বাংলা'], ['hi', 'हिन्दी']].map(([v, l]) => <Choice key={v} checked={(s.language ?? 'auto') === v} onClick={() => save({ language: v })}>{l}</Choice>)}
          </div>
        </>
      ),
    },
    {
      title: 'Light or dark?',
      body: (
        <div role="radiogroup" aria-label="How Lumen looks" className="grid grid-cols-3 gap-2">
          {[['system', 'Like my device', Monitor], ['light', 'Light', Sun], ['dark', 'Dark', Moon]].map(([v, l, I]) => <Choice key={v} icon={I} checked={(s.theme ?? 'system') === v} onClick={() => save({ theme: v })}>{l}</Choice>)}
        </div>
      ),
    },
    {
      title: 'Should Lumen remember things about you?',
      body: (
        <>
          <p className="text-sm text-ink-2">Like your exam dates, your city or how you like answers. You can see, edit or delete each memory in Settings.</p>
          <div role="radiogroup" aria-label="Memory" className="mt-3 grid grid-cols-2 gap-2">
            <Choice icon={Brain} checked={s.memoryEnabled !== false} onClick={() => save({ memoryEnabled: true })}>Yes, remember</Choice>
            <Choice checked={s.memoryEnabled === false} onClick={() => save({ memoryEnabled: false })}>Not now</Choice>
          </div>
        </>
      ),
    },
  ];
  const cur = steps[step];

  return (
    <section aria-label="Getting started" className="mt-8 w-full animate-fade-up rounded-2xl border border-line bg-surface-2 p-5 text-left shadow-sm">
      <div className="flex items-center gap-3">
        <span className="tabular text-xs font-medium text-lumen-700 dark:text-lumen-400">Step {step + 1} of 3</span>
        <div className="flex gap-1" aria-hidden>{steps.map((_, n) => <span key={n} className={cn('h-1 rounded-full transition-all duration-base', n === step ? 'w-6 bg-lumen-500' : n < step ? 'w-3 bg-lumen-500/50' : 'w-3 bg-ink/15')} />)}</div>
        <button type="button" onClick={done} aria-label="Skip getting started" className="ml-auto grid h-7 w-7 place-items-center rounded-md text-ink-3 transition hover:bg-surface-1 hover:text-ink"><X aria-hidden className="h-4 w-4" /></button>
      </div>
      <h3 className="mt-3 font-semibold text-ink">{cur.title}</h3>
      <div key={step} className="mt-3 animate-fade-in">{cur.body}</div>
      {error && <p role="alert" className="mt-3 text-sm text-danger">{error}</p>}
      <div className="mt-5 flex items-center justify-between">
        <Button variant="ghost" size="sm" onClick={() => setStep((n) => n - 1)} className={cn(step === 0 && 'invisible')}>Back</Button>
        {step < 2
          ? <Button size="sm" onClick={() => setStep((n) => n + 1)}>Continue</Button>
          : <Button size="sm" onClick={() => { confetti(); done(); }}>Start chatting</Button>}
      </div>
    </section>
  );
}
