'use client';
import { clockOpts, dateLocale } from '@/lib/format';
import { X as XClose } from 'lucide-react';
// Phase N: Settings → Developers. Personal API keys (shown once), Discord/Slack webhooks, and
// linking Telegram / WhatsApp (shown as "not set up yet" until the server has their keys).
// Also the "Send summary to Discord/Slack" dialog used from a chat's ⋯ menu.
import { useCallback, useEffect, useState } from 'react';
import { API_URL, api } from '@/lib/api';
import { useSite } from '@/lib/site';
import { Button } from './ui';

const card = 'rounded-xl border border-stone-200 p-3 dark:border-stone-800';
const input = 'w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm dark:border-stone-700 dark:bg-stone-950';
const ago = (d) => (d ? new Date(d).toLocaleString(dateLocale(), clockOpts({ day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })) : 'never');

function ApiKeys() {
  const [keys, setKeys] = useState(null);
  const [name, setName] = useState('');
  const [fresh, setFresh] = useState(null);
  const [msg, setMsg] = useState('');
  useEffect(() => { api('/api/developer/keys').then((r) => setKeys(r.keys)).catch((err) => setMsg(err.message)); }, []);
  async function create(e) {
    e.preventDefault();
    try {
      const { key } = await api('/api/developer/keys', { method: 'POST', body: { name } });
      setFresh(key.key);
      setKeys((k) => [{ ...key, key: undefined }, ...(k ?? [])]);
      setName('');
      setMsg('');
    } catch (err) { setMsg(err.message); }
  }
  async function revoke(k) {
    if (!window.confirm(`Delete the key “${k.name}”? Scripts using it stop working.`)) return;
    try { await api(`/api/developer/keys/${k.id}`, { method: 'DELETE' }); setKeys((l) => l.filter((x) => x.id !== k.id)); } catch (err) { setMsg(err.message); }
  }
  return (
    <section aria-label="API keys" className="space-y-2">
      <h3 className="font-semibold">🔑 API keys</h3>
      <p className="text-xs text-stone-500">Use Lumen from your own scripts. A key acts as you and uses your normal daily limit. Keep it secret.</p>
      {fresh && (
        <div role="status" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm dark:border-amber-700 dark:bg-amber-900/20">
          <p className="font-medium">Copy your new key now. It will not be shown again.</p>
          <input readOnly value={fresh} aria-label="New API key" onFocus={(e) => e.target.select()} className="mt-2 w-full rounded bg-white px-2 py-1 font-mono text-xs dark:bg-stone-950" />
          <pre className="mt-2 overflow-x-auto rounded bg-stone-900 p-2 text-xs text-stone-100">{`curl -X POST ${API_URL}/api/v1/ask \\\n  -H "Authorization: Bearer YOUR_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d '{"question":"Explain photosynthesis in 2 lines"}'`}</pre>
          <div className="mt-2 flex gap-2">
            <Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => navigator.clipboard?.writeText(fresh)}>Copy key</Button>
            <Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => setFresh(null)}>I saved it</Button>
          </div>
        </div>
      )}
      <form onSubmit={create} className="flex gap-2">
        <input required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} placeholder="Key name, e.g. My Python script" aria-label="Key name" className={input} />
        <Button type="submit" className="shrink-0">Create key</Button>
      </form>
      {msg && <p role="alert" className="text-sm text-red-600">{msg}</p>}
      {keys?.length > 0 && (
        <ul className="space-y-1">
          {keys.map((k) => (
            <li key={k.id} className={`${card} flex items-center gap-2 text-sm`}>
              <span className="font-medium">{k.name}</span>
              <code className="text-xs text-stone-500">{k.preview}</code>
              <span className="ml-auto text-xs text-stone-500">last used {ago(k.lastUsedAt)}</span>
              <Button variant="ghost" className="px-2 py-1 text-xs text-red-600" onClick={() => revoke(k)} aria-label={`Delete key ${k.name}`}>Delete</Button>
            </li>
          ))}
        </ul>
      )}
      <details className="text-xs text-stone-500">
        <summary className="cursor-pointer">What can a key do?</summary>
        <ul className="mt-1 list-disc pl-5">
          <li><code>GET /api/v1/me</code>: your name and today&apos;s usage</li>
          <li><code>POST /api/v1/ask</code> {'{question}'}: a one-off answer</li>
          <li><code>GET /api/v1/chats</code>, <code>POST /api/v1/chats</code>, <code>GET /api/v1/chats/:id</code></li>
          <li><code>POST /api/v1/chats/:id/messages</code> {'{content}'}: send a message and get the reply</li>
        </ul>
      </details>
    </section>
  );
}

const EVENTS = [['chat_summary', 'Chat summaries'], ['daily_digest', 'My daily digest']];

function Webhooks() {
  const [hooks, setHooks] = useState(null);
  const [form, setForm] = useState({ url: '', name: '', events: ['chat_summary'] });
  const [msg, setMsg] = useState('');
  const load = useCallback(() => api('/api/developer/webhooks').then((r) => setHooks(r.webhooks)).catch((err) => setMsg(err.message)), []);
  useEffect(() => { load(); }, [load]);
  const toggle = (list, ev) => (list.includes(ev) ? list.filter((e) => e !== ev) : [...list, ev]);
  async function add(e) {
    e.preventDefault();
    try {
      const { webhook } = await api('/api/developer/webhooks', { method: 'POST', body: form });
      setHooks((h) => [webhook, ...(h ?? [])]);
      setForm({ url: '', name: '', events: ['chat_summary'] });
      setMsg('Added. Press “Send test” to check it.');
    } catch (err) { setMsg(err.message); }
  }
  async function setEvents(h, events) {
    if (!events.length) return;
    setHooks((l) => l.map((x) => (x.id === h.id ? { ...x, events } : x)));
    try { await api(`/api/developer/webhooks/${h.id}`, { method: 'PATCH', body: { events } }); } catch (err) { setHooks((l) => l.map((x) => (x.id === h.id ? h : x))); setMsg(err.message); }
  }
  async function test(h) {
    setMsg('Sending…');
    try { const r = await api(`/api/developer/webhooks/${h.id}/test`, { method: 'POST' }); setMsg(`Sent: ${r.status}`); } catch (err) { setMsg(err.message); }
    load();
  }
  async function remove(h) {
    if (!window.confirm(`Remove the ${h.kind} webhook “${h.name}”?`)) return;
    try { await api(`/api/developer/webhooks/${h.id}`, { method: 'DELETE' }); setHooks((l) => l.filter((x) => x.id !== h.id)); } catch (err) { setMsg(err.message); }
  }
  return (
    <section aria-label="Webhooks" className="space-y-2">
      <h3 className="font-semibold">🔔 Discord &amp; Slack</h3>
      <p className="text-xs text-stone-500">Paste an incoming-webhook link. Discord: channel → Edit → Integrations → Webhooks. Slack: an app with Incoming Webhooks. The link is stored encrypted.</p>
      <form onSubmit={add} className="space-y-2">
        <input required value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} placeholder="https://discord.com/api/webhooks/… or https://hooks.slack.com/services/…" aria-label="Webhook URL" className={input} />
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <input maxLength={60} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Name (optional)" aria-label="Webhook name" className={`${input} max-w-[12rem]`} />
          {EVENTS.map(([ev, label]) => (
            <label key={ev} className="flex items-center gap-1"><input type="checkbox" checked={form.events.includes(ev)} onChange={() => setForm({ ...form, events: toggle(form.events, ev) })} />{label}</label>
          ))}
          <Button type="submit" className="ml-auto" disabled={!form.events.length}>Add</Button>
        </div>
      </form>
      {msg && <p role="status" className="text-sm text-stone-600 dark:text-stone-300">{msg}</p>}
      {hooks?.map((h) => (
        <div key={h.id} className={`${card} text-sm`}>
          <div className="flex items-center gap-2">
            <span className="font-medium">{h.kind === 'discord' ? '🎮' : '💼'} {h.name}</span>
            <code className="truncate text-xs text-stone-500">{h.hint}</code>
            <span className="ml-auto shrink-0 text-xs text-stone-500">{h.lastStatus ? `${h.lastStatus}, ${ago(h.lastSentAt)}` : 'not used yet'}</span>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-3 text-xs">
            {EVENTS.map(([ev, label]) => (
              <label key={ev} className="flex items-center gap-1"><input type="checkbox" checked={h.events.includes(ev)} onChange={() => setEvents(h, toggle(h.events, ev))} aria-label={`${label} for ${h.name}`} />{label}</label>
            ))}
            <Button variant="ghost" className="ml-auto px-2 py-1" onClick={() => test(h)}>Send test</Button>
            <Button variant="ghost" className="px-2 py-1 text-red-600" onClick={() => remove(h)} aria-label={`Remove webhook ${h.name}`}>Remove</Button>
          </div>
        </div>
      ))}
    </section>
  );
}

function Bridge({ provider, info, onChanged }) {
  const [code, setCode] = useState(null);
  const [msg, setMsg] = useState('');
  const name = provider === 'telegram' ? 'Telegram' : 'WhatsApp';
  async function connect() {
    try { setCode(await api(`/api/bridges/${provider}/code`, { method: 'POST' })); setMsg(''); } catch (err) { setMsg(err.message); }
  }
  async function unlink(l) {
    try { await api(`/api/bridges/links/${l.id}`, { method: 'DELETE' }); onChanged(); } catch (err) { setMsg(err.message); }
  }
  return (
    <div className={`${card} text-sm`} aria-label={`${name} bridge`}>
      <div className="flex items-center gap-2">
        <span className="font-medium">{provider === 'telegram' ? '✈️' : '🟢'} {name}</span>
        {info.configured ? <Button variant="ghost" className="ml-auto px-2 py-1 text-xs" onClick={connect}>Connect {name}</Button>
          : <span className="ml-auto text-xs text-stone-500">Not set up on this server yet</span>}
      </div>
      {!info.configured && <p className="mt-1 text-xs text-stone-500">An admin needs to add the {provider === 'telegram' ? 'bot token from @BotFather' : 'WhatsApp Cloud API keys from Meta'} first.</p>}
      {code && (
        <div role="status" className="mt-2 rounded-lg bg-stone-100 p-2 dark:bg-stone-800">
          <p>{code.instruction}. Code: <code className="font-mono text-base font-semibold tracking-widest">{code.code}</code> (valid 15 minutes)</p>
          {code.link && <a href={code.link} target="_blank" rel="noreferrer" className="text-lumen-700 underline dark:text-lumen-300">Open {name}</a>}
          <Button variant="ghost" className="ml-2 px-2 py-1 text-xs" onClick={() => { setCode(null); onChanged(); }}>Done</Button>
        </div>
      )}
      {info.links.map((l) => (
        <div key={l.id} className="mt-2 flex items-center gap-2 text-xs">
          <span>Linked{l.label ? ` to ${l.label}` : ''} since {ago(l.createdAt)}</span>
          <Button variant="ghost" className="ml-auto px-2 py-1 text-red-600" onClick={() => unlink(l)}>Unlink</Button>
        </div>
      ))}
      {msg && <p role="alert" className="mt-1 text-xs text-red-600">{msg}</p>}
    </div>
  );
}

function Bridges() {
  const { feature } = useSite();
  const [status, setStatus] = useState(null);
  const load = useCallback(() => api('/api/bridges').then(setStatus).catch(() => {}), []);
  useEffect(() => { load(); }, [load]);
  const shown = ['telegram', 'whatsapp'].filter((p) => feature(`${p}_bridge`));
  if (!status || !shown.length) return null;
  return (
    <section aria-label="Chat apps" className="space-y-2">
      <h3 className="font-semibold">💬 Chat from other apps</h3>
      <p className="text-xs text-stone-500">Link once with a code, then message Lumen from the app. Replies use your daily limit; /new starts a new chat.</p>
      {shown.map((p) => <Bridge key={p} provider={p} info={status[p]} onChanged={load} />)}
    </section>
  );
}

export function DevelopersPanel() {
  const { feature } = useSite();
  return (
    <div className="space-y-6">
      {feature('developer_api') && <ApiKeys />}
      {feature('webhooks') && <Webhooks />}
      <Bridges />
    </div>
  );
}

// From a chat's ⋯ menu: pick a webhook, Lumen writes a short summary and posts it.
export function SendSummaryDialog({ chat, onClose }) {
  const [hooks, setHooks] = useState(null);
  const [pick, setPick] = useState('');
  const [state, setState] = useState({ busy: false, msg: '', summary: '' });
  useEffect(() => {
    api('/api/developer/webhooks').then((r) => {
      const usable = r.webhooks.filter((h) => h.events.includes('chat_summary'));
      setHooks(usable);
      setPick(usable[0]?.id ?? '');
    }).catch((err) => setState((s) => ({ ...s, msg: err.message })));
  }, []);
  async function send() {
    setState({ busy: true, msg: 'Writing the summary…', summary: '' });
    try {
      const r = await api(`/api/developer/webhooks/${pick}/summary`, { method: 'POST', body: { chatId: chat.id } });
      setState({ busy: false, msg: 'Posted ✓', summary: r.summary });
    } catch (err) { setState({ busy: false, msg: err.message, summary: '' }); }
  }
  return (
    <div className="fixed inset-0 z-50 grid animate-fade-in place-items-center bg-stone-950/40 p-3 backdrop-blur-[2px]" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Send summary" onClick={(e) => e.stopPropagation()} className="w-full max-w-md rounded-2xl border border-line bg-surface-2 p-4 text-sm shadow-lg animate-fade-up">
        <div className="mb-2 flex items-center justify-between"><h2 className="font-semibold">Send a summary to Discord / Slack</h2>
          <Button variant="ghost" onClick={onClose} aria-label="Close summary" className="px-2 py-1"><XClose aria-hidden className="h-4 w-4" /></Button></div>
        {!hooks ? <p className="text-stone-500">Loading…</p> : !hooks.length ? (
          <p className="text-stone-500">No webhook for chat summaries yet. Add one in Settings → Developers.</p>
        ) : (
          <div className="space-y-2">
            <select value={pick} onChange={(e) => setPick(e.target.value)} aria-label="Webhook" className={input}>
              {hooks.map((h) => <option key={h.id} value={h.id}>{h.kind === 'discord' ? 'Discord' : 'Slack'}: {h.name}</option>)}
            </select>
            <Button onClick={send} disabled={state.busy || !pick}>Summarise and send</Button>
          </div>
        )}
        {state.msg && <p role="status" className="mt-2">{state.msg}</p>}
        {state.summary && <pre className="mt-2 whitespace-pre-wrap rounded-lg bg-stone-100 p-2 text-xs dark:bg-stone-800">{state.summary}</pre>}
      </div>
    </div>
  );
}
