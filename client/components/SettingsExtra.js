'use client';
import { NotifyPrefs } from './PreferencePanels';
// Settings tabs added in phase A: Notifications (push on this device, install the app) and
// AI key (bring your own Gemini key).
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useSite } from '@/lib/site';
import { canInstall, currentSubscription, disablePush, enablePush, installApp, onInstallChange, pushSupported } from '@/lib/push';
import { Button } from './ui';

const note = 'rounded-lg bg-stone-100 px-3 py-2 text-sm text-stone-600 dark:bg-stone-800 dark:text-stone-300';

export function NotificationsPanel() {
  const { feature } = useSite();
  const [info, setInfo] = useState(null);
  const [subscribed, setSubscribed] = useState(false);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [installable, setInstallable] = useState(false);
  const [supported, setSupported] = useState(false);

  useEffect(() => {
    setSupported(pushSupported());
    api('/api/push').then(setInfo).catch((err) => setStatus(err.message));
    currentSubscription().then((s) => setSubscribed(Boolean(s))).catch(() => {});
    setInstallable(canInstall());
    return onInstallChange(setInstallable);
  }, []);

  const run = async (fn) => {
    setBusy(true);
    setStatus('');
    try { await fn(); } catch (err) { setStatus(err.message); } finally { setBusy(false); }
  };
  const turnOn = () => run(async () => { await enablePush(info.publicKey); setSubscribed(true); setStatus('Notifications are on for this device.'); setInfo(await api('/api/push')); });
  const turnOff = () => run(async () => { await disablePush(); setSubscribed(false); setStatus('Notifications are off for this device.'); setInfo(await api('/api/push')); });
  const sendTest = () => run(async () => {
    const r = await api('/api/push/test', { method: 'POST' });
    setStatus(r.pushed ? `Sent to ${r.pushed} device${r.pushed === 1 ? '' : 's'}, and to your 🔔 inbox.` : 'Sent to your 🔔 inbox (no device has push turned on).');
  });

  return (
    <div className="space-y-4 text-sm">
      <NotifyPrefs />
      <section className="space-y-2">
        <h3 className="font-medium">Notifications on this device</h3>
        <p className="text-stone-600 dark:text-stone-400">Reminders and replies you asked to be told about appear in the 🔔 inbox. With push on, this device also shows them when Lumen is closed.</p>
        {!feature('push_notifications') ? <p className={note}>Push notifications are switched off right now.</p>
          : info && !info.configured ? <p className={note}>Push isn&apos;t set up on this server yet, so notifications appear only in the 🔔 inbox.</p>
          : !supported ? <p className={note}>This browser can&apos;t show push notifications. On iPhone, add Lumen to the Home Screen first.</p>
          : (
            <div className="flex flex-wrap items-center gap-2">
              {subscribed
                ? <Button variant="outline" disabled={busy} onClick={turnOff}>Turn off on this device</Button>
                : <Button disabled={busy || !info} onClick={turnOn}>Turn on for this device</Button>}
              <span className="text-xs text-stone-500">{info ? `${info.devices} device${info.devices === 1 ? '' : 's'} with push on` : ''}</span>
            </div>
          )}
        <Button variant="ghost" disabled={busy} onClick={sendTest} className="px-0 text-lumen-700 dark:text-lumen-300">Send me a test notification</Button>
      </section>
      <section className="space-y-2 border-t border-stone-200 pt-4 dark:border-stone-800">
        <h3 className="font-medium">Install Lumen</h3>
        <p className="text-stone-600 dark:text-stone-400">Use Lumen like an app, with its own icon and window.</p>
        {installable
          ? <Button variant="outline" onClick={() => installApp()}>Install as an app</Button>
          : <p className="text-xs text-stone-500">Already installed, or use your browser&apos;s menu: “Install Lumen” / “Add to Home screen”.</p>}
      </section>
      {status && <p role="status" className="text-sm text-stone-700 dark:text-stone-300">{status}</p>}
    </div>
  );
}

export function AiKeyPanel() {
  const { user, setUser } = useAuth();
  const { feature } = useSite();
  const [key, setKey] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const current = user.aiKey?.last4 ? user.aiKey : null;

  async function save(e) {
    e.preventDefault();
    setBusy(true);
    setStatus('Checking the key with Google…');
    try {
      const r = await api('/api/me/ai-key', { method: 'PUT', body: { apiKey: key.trim() } });
      setUser({ ...user, aiKey: r.aiKey });
      setKey('');
      setStatus('Saved. Your replies now use your own key, with no daily limit.');
    } catch (err) {
      setStatus(err.fieldErrors?.apiKey || err.message);
    } finally { setBusy(false); }
  }
  async function remove() {
    setBusy(true);
    try {
      await api('/api/me/ai-key', { method: 'DELETE' });
      setUser({ ...user, aiKey: { last4: null, addedAt: null } });
      setStatus('Removed. Lumen\'s shared key and the daily limit apply again.');
    } catch (err) { setStatus(err.message); } finally { setBusy(false); }
  }

  if (!feature('own_ai_key')) return <p className={note}>Using your own key is switched off right now.</p>;
  return (
    <div className="space-y-4 text-sm">
      <p className="text-stone-600 dark:text-stone-400">
        Lumen shares a small free Gemini allowance between everyone, so there is a daily message limit. Add your own free key and your
        replies use it instead: no daily limit in Lumen (Google&apos;s own free limits for your key still apply).
      </p>
      <ol className="list-decimal space-y-1 pl-5 text-stone-600 dark:text-stone-400">
        <li>Open <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer" className="font-medium text-lumen-700 underline dark:text-lumen-300">aistudio.google.com/apikey</a> and sign in with Google.</li>
        <li>Create an API key (free) and copy it.</li>
        <li>Paste it below. It is checked with Google, stored encrypted, and never shown again.</li>
      </ol>
      {current && (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 dark:border-emerald-800 dark:bg-emerald-950/40">
          <span>Using your key ending in <strong className="font-mono">…{current.last4}</strong></span>
          <Button variant="ghost" disabled={busy} onClick={remove} className="px-2 py-1 text-red-600">Remove</Button>
        </div>
      )}
      <form onSubmit={save} className="flex gap-2">
        <input type="password" autoComplete="off" spellCheck={false} aria-label="Your Gemini API key" placeholder={current ? 'Replace with a new key' : 'Paste your Gemini API key'}
          value={key} onChange={(e) => setKey(e.target.value)} className="min-w-0 flex-1 rounded-lg border border-stone-300 bg-white px-3 py-2 font-mono outline-none focus:ring-2 focus:ring-lumen-500 dark:border-stone-700 dark:bg-stone-950" />
        <Button type="submit" disabled={busy || key.trim().length < 20}>Save key</Button>
      </form>
      {status && <p role="status">{status}</p>}
    </div>
  );
}

// My own slash commands: type /command in the message box to insert the prompt.
export function PromptsPanel() {
  const [data, setData] = useState(null);
  const [form, setForm] = useState({ command: '', title: '', text: '' });
  const [editing, setEditing] = useState(null);
  const [status, setStatus] = useState('');
  const load = () => api('/api/prompts').then(setData).catch((err) => setStatus(err.message));
  useEffect(() => { load(); }, []);
  const input = 'w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-lumen-500 dark:border-stone-700 dark:bg-stone-950';
  async function save(e) {
    e.preventDefault();
    setStatus('');
    try {
      if (editing) await api(`/api/prompts/${editing}`, { method: 'PATCH', body: form });
      else await api('/api/prompts', { method: 'POST', body: form });
      setForm({ command: '', title: '', text: '' });
      setEditing(null);
      setStatus('Saved. Type its /command in the message box.');
      load();
    } catch (err) { setStatus(err.fieldErrors?.command || err.message); }
  }
  async function remove(p) {
    try { await api(`/api/prompts/${p.id}`, { method: 'DELETE' }); load(); } catch (err) { setStatus(err.message); }
  }
  return (
    <div className="space-y-4 text-sm">
      <p className="text-stone-600 dark:text-stone-400">Type <kbd className="rounded bg-stone-200 px-1 dark:bg-stone-800">/</kbd> at the start of the message box to insert a saved prompt.</p>
      <form onSubmit={save} className="space-y-2 rounded-xl border border-stone-200 p-3 dark:border-stone-800">
        <div className="flex gap-2">
          <span className="flex items-center rounded-lg bg-stone-100 px-2 font-mono dark:bg-stone-800">/</span>
          <input aria-label="Command" placeholder="exam-notes" required maxLength={24} value={form.command} onChange={(e) => setForm({ ...form, command: e.target.value })} className={`${input} font-mono`} />
          <input aria-label="Prompt name" placeholder="Exam notes" required maxLength={60} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className={input} />
        </div>
        <textarea aria-label="Prompt text" placeholder="Make short exam notes on: " required maxLength={4000} rows={3} value={form.text} onChange={(e) => setForm({ ...form, text: e.target.value })} className={input} />
        <div className="flex gap-2">
          <Button type="submit">{editing ? 'Save changes' : 'Add prompt'}</Button>
          {editing && <Button variant="ghost" onClick={() => { setEditing(null); setForm({ command: '', title: '', text: '' }); }}>Cancel</Button>}
        </div>
      </form>
      {status && <p role="status">{status}</p>}
      {data && (
        <>
          <h3 className="font-medium">Mine</h3>
          {data.mine.length === 0 ? <p className="text-stone-500">None yet.</p> : (
            <ul className="space-y-1">{data.mine.map((p) => (
              <li key={p.id} className="flex items-center gap-2 rounded-lg border border-stone-200 px-3 py-1.5 dark:border-stone-800">
                <span className="font-mono text-lumen-700 dark:text-lumen-300">/{p.command}</span><span className="min-w-0 flex-1 truncate">{p.title}</span>
                <button type="button" className="text-xs text-lumen-700 hover:underline dark:text-lumen-300" onClick={() => { setEditing(p.id); setForm({ command: p.command, title: p.title, text: p.text }); }}>Edit</button>
                <button type="button" className="text-xs text-red-600 hover:underline" aria-label={`Delete /${p.command}`} onClick={() => remove(p)}>Delete</button>
              </li>
            ))}</ul>
          )}
          <h3 className="font-medium">Built in</h3>
          <ul className="grid gap-1 sm:grid-cols-2">{data.builtIns.map((p) => (
            <li key={p.command} className="truncate text-stone-600 dark:text-stone-400"><span className="font-mono">/{p.command}</span> · {p.title}</li>
          ))}</ul>
        </>
      )}
    </div>
  );
}
