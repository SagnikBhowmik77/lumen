'use client';
// Phase Z3: what the app asks of an account before (or while) chatting:
// - ConsentGate: accept the terms and privacy policy (accounts that skipped it, or after a change).
// - Banners: waiting for a parent's consent (under 18), and "confirm your email".
// - DataPanel (Settings → Your data): download everything; delete the account (14 days to change your mind).
import { useState } from 'react';
import Link from 'next/link';
import { MailCheck, ShieldCheck, Hourglass } from 'lucide-react';
import { API_URL, api, getToken } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { Button, Modal } from './ui';

export function ConsentGate() {
  const { account, setUser, setAccount } = useAuth();
  const [terms, setTerms] = useState(false);
  const [privacy, setPrivacy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!account?.requireConsent || !account.consent?.needed) return null;
  const changed = Boolean(account.consent.at);
  async function accept() {
    setBusy(true); setError('');
    try {
      const r = await api('/api/me/consent', { method: 'POST', body: { terms, privacy, adult: account.consent.adult !== false } });
      setUser(r.user); setAccount(r.account);
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  }
  return (
    <Modal open onOpenChange={() => {}} title={changed ? 'We updated our terms' : 'Before you start'} size="sm"
      description={changed ? 'Please read what changed and agree to keep using Lumen.' : 'Please read and agree to how Lumen works and what it does with your data.'}>
      <div className="space-y-3 text-sm">
        <label className="flex items-start gap-3"><input type="checkbox" className="mt-1 accent-lumen-500" checked={terms} onChange={(e) => setTerms(e.target.checked)} />
          <span>I agree to the <Link href="/terms" target="_blank" className="font-medium underline">terms of service</Link>.</span></label>
        <label className="flex items-start gap-3"><input type="checkbox" className="mt-1 accent-lumen-500" checked={privacy} onChange={(e) => setPrivacy(e.target.checked)} />
          <span>I have read the <Link href="/privacy" target="_blank" className="font-medium underline">privacy policy</Link>, including that chats are processed by Google Gemini.</span></label>
        {error && <p role="alert" className="text-danger">{error}</p>}
        <Button onClick={accept} disabled={!terms || !privacy} loading={busy} className="w-full">Agree and continue</Button>
      </div>
    </Modal>
  );
}

export function AccountBanners() {
  const { user, account, flash, setFlash } = useAuth();
  const [sent, setSent] = useState('');
  if (flash) {
    return (
      <div role="region" aria-label="Welcome back" className="flex items-center gap-3 border-b border-success/30 bg-success/10 px-4 py-2 text-sm text-ink">
        <ShieldCheck aria-hidden className="h-4 w-4 text-success" /><span className="flex-1">{flash}</span>
        <button type="button" onClick={() => setFlash('')} className="text-xs font-medium underline">Dismiss</button>
      </div>
    );
  }
  if (!account || !user) return null;
  if (account.consent?.parentPending) {
    return (
      <div role="region" aria-label="Waiting for a parent" className="flex items-start gap-3 border-b border-warning/30 bg-warning/10 px-4 py-2.5 text-sm text-ink">
        <Hourglass aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
        <p>Waiting for your parent or guardian to agree. We emailed them a link; you can chat once they do.</p>
      </div>
    );
  }
  if (account.emailService && !account.emailVerified) {
    const resend = async () => {
      try { await api('/api/me/verify-email/resend', { method: 'POST' }); setSent('Sent. Check your inbox (and spam).'); } catch (err) { setSent(err.message); }
    };
    return (
      <div role="region" aria-label="Confirm your email" className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line bg-surface-1 px-4 py-2 text-sm">
        <MailCheck aria-hidden className="h-4 w-4 text-lumen-600 dark:text-lumen-400" />
        <span>Confirm your email ({user.email}) so you can reset your password if you forget it.</span>
        {sent ? <span className="text-ink-3">{sent}</span> : <button type="button" onClick={resend} className="font-medium text-lumen-700 underline dark:text-lumen-400">Resend confirmation email</button>}
      </div>
    );
  }
  return null;
}

export function DataPanel() {
  const { user, account, signOut } = useAuth();
  const [password, setPassword] = useState('');
  const [mode, setMode] = useState('scheduled');
  const [state, setState] = useState('');
  const [busy, setBusy] = useState(false);
  async function download() {
    setState('Preparing your file…');
    try {
      const res = await fetch(`${API_URL}/api/me/export`, { headers: { authorization: `Bearer ${getToken()}` } });
      if (!res.ok) throw new Error('Could not prepare the file. Try again.');
      const blob = await res.blob();
      const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `lumen-data-${new Date().toISOString().slice(0, 10)}.json` });
      a.click();
      URL.revokeObjectURL(a.href);
      setState('Downloaded.');
    } catch (err) { setState(err.message); }
  }
  async function remove(e) {
    e.preventDefault();
    if (!window.confirm(mode === 'now' ? 'Delete your account and everything in it now? This cannot be undone.' : 'Delete your account in 14 days? Signing in before then cancels it.')) return;
    setBusy(true); setState('');
    try {
      await api('/api/me', { method: 'DELETE', body: { password, mode } });
      await signOut();
    } catch (err) { setState(err.message); setBusy(false); }
  }
  return (
    <div className="space-y-5 text-sm">
      <section className="space-y-2 rounded-xl border border-line p-4">
        <h3 className="flex items-center gap-2 font-semibold"><ShieldCheck aria-hidden className="h-4 w-4 text-lumen-600 dark:text-lumen-400" />Download my data</h3>
        <p className="text-ink-2">Everything Lumen stores for your account (chats, memories, files list, settings) as one file. Passwords and keys are left out.</p>
        <Button variant="secondary" size="sm" onClick={download}>Download my data</Button>
        <p className="text-xs text-ink-3">Email: {user.email}{account?.emailService ? (account.emailVerified ? ' · confirmed' : ' · not confirmed yet') : ''}. Read the <a href="/privacy" target="_blank" className="underline">privacy policy</a> and <a href="/terms" target="_blank" className="underline">terms</a>.</p>
      </section>
      <form onSubmit={remove} className="space-y-3 rounded-xl border border-danger/30 p-4">
        <h3 className="font-semibold text-danger">Delete my account</h3>
        <div role="radiogroup" aria-label="When to delete" className="space-y-2">
          <label className="flex items-start gap-2"><input type="radio" name="del" className="mt-1 accent-lumen-500" checked={mode === 'scheduled'} onChange={() => setMode('scheduled')} />
            <span><b>In 14 days</b> (recommended). You are signed out now; signing in before then cancels it.</span></label>
          <label className="flex items-start gap-2"><input type="radio" name="del" className="mt-1 accent-lumen-500" checked={mode === 'now'} onChange={() => setMode('now')} />
            <span><b>Right now</b>. Everything is removed at once and cannot be brought back.</span></label>
        </div>
        <label className="block"><span className="mb-1 block font-medium">Your password</span>
          <input type="password" aria-label="Password to delete the account" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" className="w-full" required /></label>
        <Button type="submit" variant="danger" size="sm" loading={busy} disabled={!password}>Delete my account</Button>
      </form>
      {state && <p role="status" className="text-ink-2">{state}</p>}
    </div>
  );
}
