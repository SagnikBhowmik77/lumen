'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth';
import { API_URL, api } from '@/lib/api';
import { startAuthentication, browserSupportsWebAuthn } from '@simplewebauthn/browser';
import { AlertCircle, ArrowLeft, Brain, Eye, EyeOff, FileText, KeyRound, Languages } from 'lucide-react';
import { Button, Field, Logo, cn } from './ui';
import Orb from './Orb';
import { markOnboarding } from './Onboarding';

export default function AuthForm({ mode }) {
  const isRegister = mode === 'register';
  const { user, login, register, notice, twoFactor, passkey } = useAuth();
  // Phase L: the code step for two-factor accounts, passkeys, Google / GitHub (when set up).
  const [ticket, setTicket] = useState(null);
  const [code, setCode] = useState('');
  const [providers, setProviders] = useState({});
  const [canPasskey, setCanPasskey] = useState(false);
  useEffect(() => {
    setCanPasskey(browserSupportsWebAuthn());
    api('/api/auth/oauth/providers').then((r) => setProviders(r.providers)).catch(() => {});
  }, []);
  async function withPasskey() {
    setBusy(true);
    setMessage('');
    try {
      const { challengeId, options } = await api('/api/auth/passkey/options', { method: 'POST' });
      const response = await startAuthentication({ optionsJSON: options });
      await passkey({ challengeId, response });
      router.replace('/');
    } catch (err) {
      setMessage(err.name === 'NotAllowedError' ? 'Passkey sign-in was cancelled.' : err.message);
    } finally {
      setBusy(false);
    }
  }
  async function sendCode(e) {
    e.preventDefault();
    setBusy(true);
    setMessage('');
    try { await twoFactor(ticket, code); router.replace('/'); } catch (err) { setMessage(err.message); if (err.code === 'ticket_expired') setTicket(null); } finally { setBusy(false); }
  }
  const router = useRouter();
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [errors, setErrors] = useState({});
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [reveal, setReveal] = useState(false);
  // Phase Z3: consent and age at sign-up.
  const [agree, setAgree] = useState(false);
  const [minor, setMinor] = useState(false);
  const [parentEmail, setParentEmail] = useState('');

  useEffect(() => { if (user) router.replace('/'); }, [user, router]);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    setMessage('');
    try {
      // Phase K: signed up from a friend's link (?ref=code): both get extra messages.
      const ref = isRegister ? new URLSearchParams(window.location.search).get('ref') : null;
      if (isRegister) {
        await register({ ...form, ...(ref && /^[a-z0-9]{8}$/i.test(ref) && { ref }), consent: { terms: agree, privacy: agree }, adult: !minor, ...(minor && { parentEmail: parentEmail.trim() }) });
        markOnboarding();
      }
      else {
        const r = await login({ email: form.email, password: form.password });
        if (r?.twoFactorRequired) { setTicket(r.ticket); return; }
      }
      router.replace('/');
    } catch (err) {
      setErrors(err.fieldErrors ?? {});
      setMessage(err.message);
    } finally {
      setBusy(false);
    }
  }

  const alertBox = 'flex items-start gap-2 rounded-lg border border-danger/25 bg-danger/10 px-3 py-2.5 text-sm text-danger';
  return (
    <main className="grid min-h-screen bg-bg lg:grid-cols-[1fr_1.1fr]">
      {/* Brand panel (desktop): what you get, in plain words. */}
      <aside className="relative hidden overflow-hidden border-r border-line bg-surface-1 lg:flex lg:flex-col lg:justify-between lg:p-12">
        <div aria-hidden className="pointer-events-none absolute -left-32 top-1/3 h-[28rem] w-[28rem] rounded-full bg-lumen-500/10 blur-3xl" />
        <Link href="/" aria-label="Lumen home" className="relative w-fit"><Logo className="text-lg" /></Link>
        <div className="relative max-w-md">
          <Orb state={busy ? 'thinking' : 'idle'} size={64} />
          <h2 className="mt-8 text-display-sm font-semibold">{isRegister ? 'Meet an AI that remembers you.' : 'Good to see you again.'}</h2>
          <ul className="mt-8 space-y-4 text-ink-2">
            {[[Brain, 'Remembers what matters, and you can edit or delete it'], [Languages, 'Ask in English, বাংলা or हिन्दी'], [FileText, 'Reads your PDFs and notices, and cites the page']].map(([I, t]) => (
              <li key={t} className="flex items-center gap-3"><span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-surface-2 text-lumen-700 shadow-xs dark:text-lumen-400"><I aria-hidden className="h-4 w-4" /></span>{t}</li>
            ))}
          </ul>
        </div>
        <p className="relative text-xs text-ink-3">Free on Google Gemini’s free tier. No card needed.</p>
      </aside>

      <div className="flex flex-col px-4 py-8 sm:px-8">
        <div className="flex items-center justify-between lg:justify-end">
          <Link href="/" aria-label="Lumen home" className="lg:hidden"><Logo className="text-lg" /></Link>
          <Link href="/" className="inline-flex items-center gap-1 text-sm text-ink-3 transition hover:text-ink"><ArrowLeft aria-hidden className="h-4 w-4" />Home</Link>
        </div>
        <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-10">
          <h1 className="text-2xl font-semibold tracking-tight">{ticket ? 'Two-step check' : isRegister ? 'Create your account' : 'Log in to Lumen'}</h1>
          <p className="mt-2 text-sm text-ink-2">
            {ticket ? 'One more step to keep your account safe.' : isRegister ? 'It remembers you, reads your PDFs and speaks your language.' : 'Welcome back. Pick up where you left off.'}
          </p>
          {ticket ? (
            <form onSubmit={sendCode} className="mt-8 space-y-4 animate-fade-up">
              {message && <p role="alert" className={alertBox}><AlertCircle aria-hidden className="mt-0.5 h-4 w-4 shrink-0" />{message}</p>}
              <p className="text-sm text-ink-2">Enter the 6-digit code from your authenticator app, or one of your recovery codes.</p>
              <Field label="Code" value={code} onChange={(e) => setCode(e.target.value.trim())} autoComplete="one-time-code" inputMode="numeric" required autoFocus className="[&_input]:tabular [&_input]:tracking-[0.3em]" />
              <Button type="submit" size="lg" loading={busy} disabled={busy || code.length < 6} className="w-full">{busy ? 'Checking…' : 'Continue'}</Button>
              <Button type="button" variant="ghost" size="sm" className="w-full" onClick={() => { setTicket(null); setCode(''); }}>Back</Button>
            </form>
          ) : (
            <form onSubmit={submit} className="mt-8 space-y-4">
              {(message || notice) && <p role="alert" className={cn(alertBox, 'animate-fade-in')}><AlertCircle aria-hidden className="mt-0.5 h-4 w-4 shrink-0" />{message || notice}</p>}
              {isRegister && <Field label="Name" value={form.name} onChange={set('name')} error={errors.name} autoComplete="name" required />}
              <Field label="Email" type="email" value={form.email} onChange={set('email')} error={errors.email} autoComplete="email" inputMode="email" required />
              <div className="relative">
                <Field label="Password" type={reveal ? 'text' : 'password'} value={form.password} onChange={set('password')} error={errors.password}
                  hint={isRegister && !errors.password ? 'At least 8 characters.' : undefined}
                  autoComplete={isRegister ? 'new-password' : 'current-password'} minLength={isRegister ? 8 : undefined} required className="[&_input]:pr-10" />
                <button type="button" onClick={() => setReveal((v) => !v)} aria-pressed={reveal} aria-label={reveal ? 'Hide what I typed' : 'Show what I typed'}
                  className="absolute right-1.5 top-[1.85rem] grid h-8 w-8 place-items-center rounded-md text-ink-3 transition hover:bg-surface-2 hover:text-ink">
                  {reveal ? <EyeOff aria-hidden className="h-4 w-4" /> : <Eye aria-hidden className="h-4 w-4" />}
                </button>
              </div>
              {!isRegister && <p className="-mt-1 text-right text-sm"><Link href="/forgot-password" className="text-ink-2 underline-offset-2 hover:text-ink hover:underline">Forgot password?</Link></p>}
              {isRegister && (
                <div className="space-y-3 rounded-xl border border-line bg-surface-1 p-3 text-sm">
                  <label className="flex items-start gap-2.5">
                    <input type="checkbox" required checked={agree} onChange={(e) => setAgree(e.target.checked)} aria-label="I agree to the terms and the privacy policy" className="mt-0.5 h-4 w-4 accent-lumen-500" />
                    <span>I agree to the <Link href="/terms" target="_blank" className="font-medium underline">terms</Link> and have read the <Link href="/privacy" target="_blank" className="font-medium underline">privacy policy</Link> (chats are answered by Google Gemini).</span>
                  </label>
                  <div role="radiogroup" aria-label="Your age" className="flex flex-wrap gap-x-4 gap-y-1">
                    <label className="flex items-center gap-2"><input type="radio" name="age" checked={!minor} onChange={() => setMinor(false)} className="accent-lumen-500" />I am 18 or older</label>
                    <label className="flex items-center gap-2"><input type="radio" name="age" checked={minor} onChange={() => setMinor(true)} className="accent-lumen-500" />I am under 18</label>
                  </div>
                  {minor && (
                    <Field label="A parent or guardian's email" type="email" value={parentEmail} onChange={(e) => setParentEmail(e.target.value)} required
                      hint="We email them a link. You can chat once they agree." error={errors.parentEmail} />
                  )}
                </div>
              )}
              <Button type="submit" size="lg" loading={busy} disabled={busy} className="w-full">{busy ? 'Please wait…' : isRegister ? 'Create account' : 'Log in'}</Button>
              {(!isRegister && canPasskey) || providers.google || providers.github ? (
                <div className="flex items-center gap-3 pt-2 text-2xs uppercase tracking-wider text-ink-3"><span className="h-px flex-1 bg-line" />or<span className="h-px flex-1 bg-line" /></div>
              ) : null}
              {!isRegister && canPasskey && <Button type="button" variant="outline" size="lg" disabled={busy} onClick={withPasskey} className="w-full gap-2"><KeyRound aria-hidden className="h-4 w-4" />Sign in with a passkey</Button>}
              {providers.google && <a href={`${API_URL}/api/auth/oauth/google/start`} className="flex h-11 w-full items-center justify-center rounded-lg border border-line bg-surface-2 text-sm font-medium transition hover:border-line-strong">Continue with Google</a>}
              {providers.github && <a href={`${API_URL}/api/auth/oauth/github/start`} className="flex h-11 w-full items-center justify-center rounded-lg border border-line bg-surface-2 text-sm font-medium transition hover:border-line-strong">Continue with GitHub</a>}
            </form>
          )}
          <p className="mt-8 text-sm text-ink-2">
            {isRegister ? 'Already have an account? ' : 'New to Lumen? '}
            <Link href={isRegister ? '/login' : '/register'} className="font-medium text-lumen-700 underline-offset-2 hover:underline dark:text-lumen-400">
              {isRegister ? 'Log in' : 'Create an account'}
            </Link>
          </p>
          {isRegister && <p className="mt-6 text-xs leading-relaxed text-ink-3">Replies are AI-generated and can be wrong. You can download or delete everything from Settings at any time.</p>}
        </div>
      </div>
    </main>
  );
}
