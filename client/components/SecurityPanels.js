'use client';
import { clockOpts, dateLocale } from '@/lib/format';
// Phase L: Settings → Security (devices, two-factor, passkeys, login alerts, password for Google /
// GitHub accounts), Settings → Family & class (parents and teachers manage accounts; children and
// students link with a code), "Report a reply", and the admins' list of reports.
import { useCallback, useEffect, useState } from 'react';
import { startRegistration, browserSupportsWebAuthn } from '@simplewebauthn/browser';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useSite } from '@/lib/site';
import { Button } from './ui';

const input = 'w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm dark:border-stone-700 dark:bg-stone-950';
const box = 'rounded-xl border border-stone-200 p-3 dark:border-stone-800';
const when = (d) => (d ? new Date(d).toLocaleString(dateLocale(), clockOpts({ day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })) : '—');
const DEVICE = { desktop: '💻', mobile: '📱', tablet: '📟' };

function Sessions() {
  const [list, setList] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => api('/api/security/sessions').then((r) => setList(r.sessions)).catch((err) => setError(err.message)), []);
  useEffect(() => { load(); }, [load]);
  const run = async (fn) => { setError(''); try { await fn(); await load(); } catch (err) { setError(err.message); } };
  return (
    <section className="space-y-2">
      <h3 className="font-medium">Signed-in devices</h3>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <ul aria-label="Signed-in devices" className="space-y-1">{(list ?? []).map((s) => (
        <li key={s.id} className={`${box} flex items-center gap-2 text-sm`}>
          <span className="text-lg">{DEVICE[s.deviceType]}</span>
          <span className="min-w-0 flex-1"><b>{s.browser} on {s.os}</b>{s.current && <span className="ml-1 rounded bg-emerald-100 px-1 text-xs text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300">this device</span>}
            <span className="block text-xs text-stone-500">Signed in {when(s.signedInAt)} with {s.method.replace('-', ' ')} · last seen {when(s.lastSeenAt)}</span></span>
          {!s.current && <Button variant="ghost" className="px-2 py-1 text-xs text-red-600" aria-label={`Sign out ${s.browser} on ${s.os}`} onClick={() => run(() => api(`/api/security/sessions/${s.id}`, { method: 'DELETE' }))}>Sign out</Button>}
        </li>
      ))}</ul>
      {list?.length > 1 && <Button variant="outline" onClick={() => run(() => api('/api/security/sessions/sign-out-others', { method: 'POST' }))}>Sign out all other devices</Button>}
    </section>
  );
}

function TwoFactor() {
  const { user, setUser } = useAuth();
  const [setup, setSetup] = useState(null);
  const [code, setCode] = useState('');
  const [codes, setCodes] = useState(null);
  const [error, setError] = useState('');
  const on = user.twoFactor?.enabled;
  async function start() { setError(''); try { setSetup(await api('/api/security/2fa/setup', { method: 'POST' })); } catch (err) { setError(err.message); } }
  async function confirm(e) {
    e.preventDefault(); setError('');
    try {
      const r = await api('/api/security/2fa/confirm', { method: 'POST', body: { code } });
      setCodes(r.recoveryCodes); setSetup(null); setCode('');
      setUser((u) => ({ ...u, twoFactor: { enabled: true } }));
    } catch (err) { setError(err.message); }
  }
  async function off(e) {
    e.preventDefault(); setError('');
    try { await api('/api/security/2fa/disable', { method: 'POST', body: { code } }); setCode(''); setUser((u) => ({ ...u, twoFactor: { enabled: false } })); } catch (err) { setError(err.message); }
  }
  return (
    <section aria-label="Two-factor sign-in" className="space-y-2">
      <h3 className="font-medium">Two-factor sign-in {on && <span className="text-xs text-emerald-700 dark:text-emerald-400">✓ on</span>}</h3>
      <p className="text-xs text-stone-500">After your password, Lumen asks for a 6-digit code from an authenticator app (Google Authenticator, Microsoft Authenticator, Aegis…).</p>
      {codes && (
        <div role="note" aria-label="Recovery codes" className="rounded-lg border border-amber-300 bg-amber-50 p-2 text-sm dark:border-amber-800 dark:bg-amber-950/30">
          <p className="font-medium">Save these recovery codes somewhere safe. Each works once if you lose your phone.</p>
          <p className="mt-1 grid grid-cols-2 gap-1 font-mono">{codes.map((c) => <span key={c}>{c}</span>)}</p>
          <Button variant="ghost" className="mt-1 px-0 text-xs" onClick={() => navigator.clipboard.writeText(codes.join('\n')).catch(() => {})}>Copy them</Button>
        </div>
      )}
      {!on && !setup && <Button onClick={start}>Set up two-factor sign-in</Button>}
      {setup && (
        <form onSubmit={confirm} className={`${box} space-y-2`}>
          <p className="text-sm">1. Scan this with your authenticator app (or tap the link on your phone):</p>
          <img src={setup.qr} alt="QR code for your authenticator app" width={180} height={180} className="rounded bg-white p-1" />
          <p className="text-xs">Or enter this key: <code aria-label="Setup key" className="select-all break-all">{setup.secret}</code> · <a href={setup.uri} className="underline">open in app</a></p>
          <label className="block text-sm">2. Type the 6-digit code it shows
            <input aria-label="Authenticator code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} className={input} />
          </label>
          <Button type="submit" disabled={code.length !== 6}>Turn on</Button>
        </form>
      )}
      {on && (
        <form onSubmit={off} className="flex gap-2">
          <input aria-label="Code to turn off" placeholder="Code or recovery code" value={code} onChange={(e) => setCode(e.target.value)} className={input} />
          <Button type="submit" variant="outline" disabled={code.length < 6}>Turn off</Button>
        </form>
      )}
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
    </section>
  );
}

function Passkeys() {
  const [list, setList] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api('/api/security/passkeys').then((r) => setList(r.passkeys)).catch((err) => setError(err.message)), []);
  useEffect(() => { load(); }, [load]);
  async function add() {
    setBusy(true); setError('');
    try {
      const { challengeId, options } = await api('/api/security/passkeys/options', { method: 'POST' });
      const response = await startRegistration({ optionsJSON: options });
      const name = `${/Android/.test(navigator.userAgent) ? 'Android phone' : /iPhone|iPad/.test(navigator.userAgent) ? 'iPhone' : /Windows/.test(navigator.userAgent) ? 'Windows PC' : /Mac/.test(navigator.userAgent) ? 'Mac' : 'This device'}`;
      await api('/api/security/passkeys', { method: 'POST', body: { challengeId, response, name } });
      await load();
    } catch (err) { setError(err.name === 'NotAllowedError' ? 'Cancelled.' : err.message); }
    setBusy(false);
  }
  if (typeof window !== 'undefined' && !browserSupportsWebAuthn()) return <p className="text-sm text-stone-500">This browser cannot use passkeys.</p>;
  return (
    <section aria-label="Passkeys" className="space-y-2">
      <h3 className="font-medium">Passkeys</h3>
      <p className="text-xs text-stone-500">Sign in with your fingerprint, face or screen lock instead of a password.</p>
      <ul className="space-y-1">{(list ?? []).map((p) => (
        <li key={p.id} className={`${box} flex items-center gap-2 text-sm`}>🔑 <span className="flex-1">{p.name}<span className="block text-xs text-stone-500">Added {when(p.createdAt)}{p.lastUsedAt ? ` · used ${when(p.lastUsedAt)}` : ''}</span></span>
          <Button variant="ghost" className="px-2 py-1 text-xs text-red-600" aria-label={`Remove passkey ${p.name}`} onClick={async () => { try { await api(`/api/security/passkeys/${p.id}`, { method: 'DELETE' }); load(); } catch (err) { setError(err.message); } }}>Remove</Button></li>
      ))}</ul>
      <Button variant="outline" disabled={busy} onClick={add}>{busy ? 'Waiting for your device…' : 'Add a passkey'}</Button>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
    </section>
  );
}

function SetPassword() {
  const { user, setUser } = useAuth();
  const [pw, setPw] = useState('');
  const [state, setState] = useState('');
  if (user.passwordSet !== false) return null;
  return (
    <form onSubmit={async (e) => { e.preventDefault(); try { await api('/api/security/password', { method: 'POST', body: { newPassword: pw } }); setUser((u) => ({ ...u, passwordSet: true })); setState('Password set.'); } catch (err) { setState(err.message); } }} className="space-y-2">
      <h3 className="font-medium">Set a password</h3>
      <p className="text-xs text-stone-500">You signed up with Google or GitHub. A password lets you sign in with your email too.</p>
      <div className="flex gap-2"><input type="password" aria-label="New password" minLength={8} required value={pw} onChange={(e) => setPw(e.target.value)} className={input} /><Button type="submit">Save</Button></div>
      {state && <p role="status" className="text-sm">{state}</p>}
    </form>
  );
}

export function SecurityPanel() {
  const { feature } = useSite();
  const { user, setUser } = useAuth();
  return (
    <div className="space-y-6 text-sm">
      <Sessions />
      <label className="flex items-center justify-between gap-3">
        <span><span className="block font-medium">Login alerts</span><span className="text-xs text-stone-500">A notification when your account is used on a new browser or device</span></span>
        <input type="checkbox" aria-label="Login alerts" className="accent-lumen-500" checked={user.settings?.loginAlerts !== false}
          onChange={async (e) => { const r = await api('/api/me/settings', { method: 'PATCH', body: { loginAlerts: e.target.checked } }); setUser(r.user); }} />
      </label>
      {feature('two_factor') && <TwoFactor />}
      {feature('passkeys') && <Passkeys />}
      <SetPassword />
      {(user.linked?.google || user.linked?.github) && <p className="text-xs text-stone-500">Linked: {[user.linked.google && 'Google', user.linked.github && 'GitHub'].filter(Boolean).join(', ')}</p>}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------

const FILTER_TEXT = { standard: 'Standard', strict: 'Strict (general audience)', kids: 'Kids (under 13)' };

export function FamilyPanel() {
  const [me, setMe] = useState(undefined);
  const [accounts, setAccounts] = useState([]);
  const [invite, setInvite] = useState(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    try {
      setMe((await api('/api/security/guardian/me')).guardian);
      setAccounts((await api('/api/security/guardian/managed')).accounts);
    } catch (err) { setError(err.message); }
  }, []);
  useEffect(() => { load(); }, [load]);
  const run = async (fn) => { setError(''); try { await fn(); await load(); } catch (err) { setError(err.message); } };
  if (me === undefined) return <p className="text-sm text-stone-500">Loading…</p>;
  if (me) {
    return (
      <div className="space-y-2 text-sm">
        <p role="note">👪 This account is managed by <b>{me.name}</b> ({me.role}). They set your content filter and daily limit. They cannot read your chats.</p>
      </div>
    );
  }
  return (
    <div className="space-y-5 text-sm">
      {error && <p role="alert" className="text-red-600">{error}</p>}
      <section className="space-y-2">
        <h3 className="font-medium">For parents and teachers</h3>
        <p className="text-xs text-stone-500">Make a code, and your child or student enters it in their own Settings → Family & class. You can then set their content filter and daily limit and see their usage and reports. You never see their chats.</p>
        <div className="flex gap-2">
          <Button onClick={() => run(async () => setInvite(await api('/api/security/guardian/invites', { method: 'POST', body: { role: 'parent' } })))}>Code for my child</Button>
          <Button variant="outline" onClick={() => run(async () => setInvite(await api('/api/security/guardian/invites', { method: 'POST', body: { role: 'teacher' } })))}>Code for a student</Button>
        </div>
        {invite && <p aria-label="Link code" className="rounded-lg bg-lumen-50 p-2 font-mono text-lg tracking-widest dark:bg-lumen-700/20">{invite.code} <span className="font-sans text-xs text-stone-500">valid 24 hours</span></p>}
        {accounts.length > 0 && (
          <table aria-label="Managed accounts" className="w-full text-left text-xs">
            <thead><tr><th className="py-1">Name</th><th>Filter</th><th>Kids mode</th><th>Daily limit</th><th>Today</th><th>Reports</th><th /></tr></thead>
            <tbody>{accounts.map((a) => (
              <tr key={a.id} className="border-t border-stone-200 dark:border-stone-800">
                <td className="py-1"><b>{a.name}</b><span className="block text-stone-500">{a.role}</span></td>
                <td><select aria-label={`Filter for ${a.name}`} value={a.contentFilter} onChange={(e) => run(() => api(`/api/security/guardian/managed/${a.id}`, { method: 'PATCH', body: { contentFilter: e.target.value } }))} className="rounded border border-stone-300 px-1 dark:border-stone-700 dark:bg-stone-950">
                  {Object.entries(FILTER_TEXT).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></td>
                {/* Phase W: switched on here, kids mode can only be switched off here. */}
                <td><input type="checkbox" aria-label={`Kids mode for ${a.name}`} checked={Boolean(a.kidsMode)} title={a.kidsMode && a.kidsModeBy === 'self' ? 'They switched it on with their own PIN' : ''}
                  onChange={(e) => run(() => api(`/api/security/guardian/managed/${a.id}`, { method: 'PATCH', body: { kidsMode: e.target.checked } }))} /></td>
                <td><input aria-label={`Daily limit for ${a.name}`} type="number" min={0} max={500} defaultValue={a.dailyMessageLimit ?? ''} placeholder="Default" key={`${a.id}-${a.dailyMessageLimit}`}
                  onBlur={(e) => run(() => api(`/api/security/guardian/managed/${a.id}`, { method: 'PATCH', body: { dailyMessageLimit: e.target.value === '' ? null : Number(e.target.value) } }))} className="w-16 rounded border border-stone-300 px-1 dark:border-stone-700 dark:bg-stone-950" /></td>
                <td>{a.messagesToday} msgs</td><td>{a.reports}</td>
                <td><button type="button" className="text-red-600" aria-label={`Unlink ${a.name}`} onClick={() => { if (window.confirm(`Stop managing ${a.name}?`)) run(() => api(`/api/security/guardian/managed/${a.id}`, { method: 'DELETE' })); }}>Unlink</button></td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </section>
      <section className="space-y-2">
        <h3 className="font-medium">Linking to a parent or teacher</h3>
        <form onSubmit={(e) => { e.preventDefault(); run(() => api('/api/security/guardian/accept', { method: 'POST', body: { code } })); }} className="flex gap-2">
          <input aria-label="Code from your parent or teacher" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} maxLength={12} placeholder="8-letter code" className={input} />
          <Button type="submit" disabled={code.length < 8}>Link</Button>
        </form>
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------

const REASONS = [['harmful', 'Harmful or dangerous'], ['wrong', 'Wrong or misleading'], ['inappropriate', 'Inappropriate'], ['privacy', 'Privacy problem'], ['other', 'Something else']];

export function ReportPanel({ chatId, messageId, onClose }) {
  const [reason, setReason] = useState('wrong');
  const [note, setNote] = useState('');
  const [state, setState] = useState('');
  async function send(e) {
    e.preventDefault();
    setState('sending');
    try { await api(`/api/chats/${chatId}/messages/${messageId}/report`, { method: 'POST', body: { reason, ...(note.trim() && { note: note.trim() }) } }); setState('sent'); setTimeout(onClose, 1500); } catch (err) { setState(err.message); }
  }
  return (
    <form onSubmit={send} role="region" aria-label="Report this reply" className="mt-2 space-y-2 rounded-xl border border-stone-200 bg-stone-50 p-3 text-sm dark:border-stone-800 dark:bg-stone-900/60">
      <p className="font-medium">🚩 Report this reply to the Lumen team</p>
      <select aria-label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} className={input}>{REASONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
      <textarea aria-label="What was wrong (optional)" rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} className={input} />
      <div className="flex items-center gap-2">
        <Button type="submit" disabled={state === 'sending'}>Send report</Button>
        <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
        {state === 'sent' ? <span role="status" className="text-emerald-700 dark:text-emerald-400">Thank you — reported.</span> : state && state !== 'sending' && <span role="alert" className="text-red-600">{state}</span>}
      </div>
    </form>
  );
}

export function AdminReports() {
  const [status, setStatus] = useState('open');
  const [list, setList] = useState(null);
  const load = useCallback(() => api(`/api/admin/reports?status=${status}`).then((r) => setList(r.reports)).catch(() => setList([])), [status]);
  useEffect(() => { load(); }, [load]);
  return (
    <section aria-label="Reported replies" className="rounded-2xl border border-stone-200 p-4 dark:border-stone-800">
      <div className="mb-2 flex items-center gap-2"><h2 className="font-semibold">🚩 Reported replies</h2>
        <select aria-label="Report status" value={status} onChange={(e) => setStatus(e.target.value)} className="ml-auto rounded border border-stone-300 px-1 text-sm dark:border-stone-700 dark:bg-stone-950">
          {['open', 'resolved', 'dismissed', 'all'].map((x) => <option key={x}>{x}</option>)}</select></div>
      {!list ? <p className="text-sm text-stone-500">Loading…</p> : list.length === 0 ? <p className="text-sm text-stone-500">None.</p> : (
        <ul className="space-y-2 text-sm">{list.map((r) => (
          <li key={r.id} className={box}>
            <p><b>{r.reason}</b> · {r.reporter?.name ?? 'deleted account'} · {when(r.createdAt)} · {r.status}</p>
            {r.note && <p className="text-stone-600 dark:text-stone-400">“{r.note}”</p>}
            <details><summary className="cursor-pointer text-xs text-stone-500">The reply</summary><p className="mt-1 whitespace-pre-wrap text-xs">{r.excerpt}</p></details>
            {r.status === 'open' && (
              <div className="mt-1 flex gap-2">
                <Button className="px-2 py-1 text-xs" onClick={async () => { await api(`/api/admin/reports/${r.id}`, { method: 'PATCH', body: { status: 'resolved' } }); load(); }}>Resolved</Button>
                <Button variant="outline" className="px-2 py-1 text-xs" onClick={async () => { await api(`/api/admin/reports/${r.id}`, { method: 'PATCH', body: { status: 'dismissed' } }); load(); }}>Dismiss</Button>
              </div>
            )}
          </li>
        ))}</ul>
      )}
    </section>
  );
}
