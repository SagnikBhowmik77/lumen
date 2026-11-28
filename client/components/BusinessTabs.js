'use client';
import { dateLocale, numLocale } from '@/lib/format';
// Phase X: growth and business — website widgets, plans (Razorpay, test mode), school plan
// (institutions, classes, usage reports), creator personas (gallery, copies, stats).
import { useCallback, useEffect, useState } from 'react';
import { api, API_URL, getToken } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { Button } from '@/components/ui';

const card = 'rounded-xl border border-line bg-surface-2 p-4';
const input = 'w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm dark:border-stone-700 dark:bg-stone-950';
const small = 'text-xs text-stone-500';
const empty = 'rounded-xl border border-dashed border-stone-300 p-6 text-center text-sm text-stone-500 dark:border-stone-700';
const chip = 'rounded-lg border border-stone-300 px-2 py-1 text-xs hover:border-lumen-400 dark:border-stone-700';
const rupees = (paise) => `₹${(paise / 100).toLocaleString(numLocale())}`;
const dateText = (d) => new Date(d).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short', year: 'numeric' });

function Bars({ days, field = 'messages', label }) {
  const max = Math.max(1, ...days.map((d) => d[field]));
  return (
    <div role="img" aria-label={label} className="flex h-10 items-end gap-0.5">
      {days.map((d) => <span key={d.day} title={`${d.day}: ${d[field]}`} className="flex-1 rounded-sm bg-lumen-400" style={{ height: `${Math.max(d[field] ? 8 : 2, (d[field] / max) * 100)}%`, opacity: d[field] ? 1 : 0.25 }} />)}
    </div>
  );
}

// Razorpay Checkout: loaded only when someone presses Buy.
function loadRazorpay() {
  return new Promise((resolve, reject) => {
    if (window.Razorpay) { resolve(window.Razorpay); return; }
    const s = Object.assign(document.createElement('script'), { src: 'https://checkout.razorpay.com/v1/checkout.js', async: true });
    s.onload = () => resolve(window.Razorpay);
    s.onerror = () => reject(new Error('Could not load the Razorpay checkout. Check your connection.'));
    document.body.append(s);
  });
}
async function checkout(body, { onPaid, onError }) {
  const { order } = await api('/api/billing/orders', { method: 'POST', body });
  const Razorpay = await loadRazorpay();
  new Razorpay({
    key: order.keyId, amount: order.amount, currency: order.currency, name: order.name, description: order.description, order_id: order.orderId,
    prefill: order.prefill, theme: { color: '#f59e0b' },
    handler: async (r) => {
      try { onPaid(await api('/api/billing/verify', { method: 'POST', body: { orderId: r.razorpay_order_id, paymentId: r.razorpay_payment_id, signature: r.razorpay_signature } })); } catch (err) { onError(err.message); }
    },
    modal: { ondismiss: () => onError('Payment cancelled.') },
  }).open();
}

async function download(path, filename) {
  const r = await fetch(`${API_URL}${path}`, { headers: { authorization: `Bearer ${getToken()}` } });
  if (!r.ok) throw new Error('Could not download the report');
  const url = URL.createObjectURL(await r.blob());
  Object.assign(document.createElement('a'), { href: url, download: filename }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ---------------------------------------------------------------------------------------------
// Website widgets

function WidgetCard({ w, onChange, onRemove }) {
  const [copied, setCopied] = useState(false);
  const [msg, setMsg] = useState('');
  const run = async (fn) => { setMsg(''); try { await fn(); } catch (err) { setMsg(err.message); } };
  return (
    <li aria-label={w.name} className={`${card} space-y-2 ${w.active ? '' : 'opacity-60'}`}>
      <div className="flex items-center gap-2">
        <span className="h-4 w-4 rounded-full" style={{ background: w.color }} />
        <b>{w.name}</b>
        <span className={small}>{w.today} / {w.dailyCap} today</span>
        <label className="ml-auto flex items-center gap-1 text-xs"><input type="checkbox" checked={w.active} onChange={(e) => run(async () => onChange((await api(`/api/widgets/${w.id}`, { method: 'PATCH', body: { active: e.target.checked } })).widget))} /> On</label>
      </div>
      <p className={small}>Works on: {w.origins.join(', ')}</p>
      <Bars days={w.days} label={`${w.name}: messages in the last 14 days`} />
      <label className="block text-xs">Paste this just before &lt;/body&gt; on your website:
        <textarea aria-label={`Snippet for ${w.name}`} readOnly rows={2} value={w.snippet} className={`${input} font-mono text-xs`} onFocus={(e) => e.target.select()} />
      </label>
      <p className={small}>Something already in the bottom-right corner? Add <code>data-position=&quot;left&quot;</code> to the script tag.</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={chip} onClick={() => run(async () => { await navigator.clipboard.writeText(w.snippet); setCopied(true); setTimeout(() => setCopied(false), 1500); })}>{copied ? '✓ Copied' : '📋 Copy snippet'}</button>
        <button type="button" className={chip} onClick={() => { if (window.confirm('Make a new key? The snippet already on your website will stop working.')) run(async () => onChange((await api(`/api/widgets/${w.id}/key`, { method: 'POST' })).widget)); }}>🔑 New key</button>
        <button type="button" className={`${chip} text-red-600`} onClick={() => { if (window.confirm(`Delete “${w.name}”?`)) run(async () => { await api(`/api/widgets/${w.id}`, { method: 'DELETE' }); onRemove(w.id); }); }}>Delete</button>
      </div>
      {msg && <p role="alert" className="text-xs text-red-600">{msg}</p>}
    </li>
  );
}

export function WidgetsTab() {
  const [list, setList] = useState(null);
  const [personas, setPersonas] = useState([]);
  const [docs, setDocs] = useState([]);
  const [f, setF] = useState({ name: '', personaId: '', documentIds: [], origins: '', greeting: '', color: '#f59e0b', dailyCap: 100 });
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api('/api/widgets').then((r) => setList(r.widgets)).catch((e) => setMsg(e.message));
    api('/api/personas').then((r) => setPersonas(r.personas)).catch(() => {});
    api('/api/documents').then((r) => setDocs(r.documents.filter((d) => d.status === 'ready'))).catch(() => {});
  }, []);
  async function create(e) {
    e.preventDefault();
    setBusy(true); setMsg('');
    try {
      const r = await api('/api/widgets', { method: 'POST', body: { ...f, personaId: f.personaId || null, origins: f.origins.split(/[\s,]+/).filter(Boolean), dailyCap: Number(f.dailyCap) } });
      setList((l) => [r.widget, ...(l ?? [])]);
      setF({ ...f, name: '', origins: '', greeting: '' });
    } catch (err) { setMsg(err.message); } finally { setBusy(false); }
  }
  const toggleDoc = (id) => setF((x) => ({ ...x, documentIds: x.documentIds.includes(id) ? x.documentIds.filter((d) => d !== id) : [...x.documentIds, id].slice(0, 5) }));
  return (
    <div className="space-y-3">
      <form onSubmit={create} aria-label="New widget" className={`${card} space-y-2`}>
        <h2 className="font-semibold">💬 A chat box for your website</h2>
        <p className={small}>It answers your visitors with one of your personas and your own documents (PDFs you added in chats). Each visitor message uses one of your daily messages; the daily cap keeps it in check.</p>
        <div className="grid gap-2 sm:grid-cols-2">
          <input aria-label="Widget name" required maxLength={60} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Name, e.g. Mita Sarees help" className={input} />
          <select aria-label="Persona" value={f.personaId} onChange={(e) => setF({ ...f, personaId: e.target.value })} className={input}>
            <option value="">Lumen's own voice</option>{personas.map((p) => <option key={p.id} value={p.id}>{p.emoji} {p.name}</option>)}
          </select>
        </div>
        <textarea aria-label="Website addresses" required rows={2} value={f.origins} onChange={(e) => setF({ ...f, origins: e.target.value })} placeholder="Website address(es) it will be on, e.g. https://mitasarees.in" className={input} />
        <input aria-label="Greeting" maxLength={200} value={f.greeting} onChange={(e) => setF({ ...f, greeting: e.target.value })} placeholder="Greeting (optional), e.g. Namaskar! Ask about our sarees." className={input} />
        {docs.length > 0 && (
          <fieldset className="text-sm"><legend className={small}>Answer from these documents (up to 5)</legend>
            <div className="flex flex-wrap gap-2">{docs.map((d) => <label key={d.id} className={chip}><input type="checkbox" className="mr-1" checked={f.documentIds.includes(d.id)} onChange={() => toggleDoc(d.id)} />{d.name}</label>)}</div>
          </fieldset>
        )}
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <label className="flex items-center gap-1">Colour<input aria-label="Colour" type="color" value={f.color} onChange={(e) => setF({ ...f, color: e.target.value })} /></label>
          <label className="flex items-center gap-1">Daily cap<input aria-label="Daily cap" type="number" min={1} max={1000} value={f.dailyCap} onChange={(e) => setF({ ...f, dailyCap: e.target.value })} className={`${input} w-24`} /></label>
          <Button type="submit" disabled={busy}>Make the widget</Button>
        </div>
        {msg && <p role="alert" className="text-sm text-red-600">{msg}</p>}
      </form>
      {list === null ? <p className={small}>Loading…</p> : list.length === 0 ? <p className={empty}>No widgets yet.</p> : (
        <ul className="space-y-2">{list.map((w) => <WidgetCard key={w.id} w={w} onChange={(n) => setList((l) => l.map((x) => (x.id === n.id ? n : x)))} onRemove={(id) => setList((l) => l.filter((x) => x.id !== id))} />)}</ul>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Plans

export function PlansTab() {
  const { setUser } = useAuth();
  const [st, setSt] = useState(null);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api('/api/billing').then(setSt).catch((e) => setMsg(e.message)), []);
  useEffect(() => { load(); }, [load]);
  async function buy() {
    setBusy(true); setMsg('');
    try {
      await checkout({ plan: 'pro' }, {
        onPaid: async () => { setMsg('⭐ Pro is on. Thank you!'); await load(); api('/api/me').then((r) => setUser(r.user)).catch(() => {}); setBusy(false); },
        onError: (m) => { setMsg(m); setBusy(false); },
      });
    } catch (err) { setMsg(err.message); setBusy(false); }
  }
  if (!st) return <p className={small}>{msg || 'Loading…'}</p>;
  const pro = st.plans.pro;
  return (
    <div className="space-y-3">
      <section aria-label="Your plan" className={card}>
        <p className="text-sm">Your plan: <b>{st.current.tier === 'pro' ? '⭐ Pro' : st.current.tier === 'school' ? '🏫 School plan' : 'Free'}</b>{st.current.until && <> until {dateText(st.current.until)}</>}</p>
      </section>
      {!st.configured && (
        <p role="note" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm dark:border-amber-700 dark:bg-amber-900/20">
          {st.blockedLive ? 'This server has live Razorpay keys but live payments are switched off (test mode only).' : 'Payments are not set up on this server yet: the owner needs to add Razorpay test keys.'}
        </p>
      )}
      <section aria-label="Lumen Pro" className={`${card} space-y-2`}>
        <div className="flex items-center gap-2"><h2 className="text-lg font-semibold">⭐ {pro.name}</h2>
          {st.configured && st.testMode && <span className="rounded-full bg-sky-100 px-2 py-0.5 text-xs text-sky-800 dark:bg-sky-900/40 dark:text-sky-200">🧪 Test mode: no real money</span>}</div>
        <p className="text-2xl font-bold">{rupees(pro.amount)} <span className="text-sm font-normal text-stone-500">for {pro.days} days</span></p>
        <ul className="list-disc pl-5 text-sm">{pro.benefits.map((b) => <li key={b}>{b}</li>)}</ul>
        <Button onClick={buy} disabled={!st.configured || busy}>{busy ? 'Opening checkout…' : st.current.tier === 'pro' ? 'Add 30 more days' : 'Get Pro'}</Button>
        {st.configured && st.testMode && <p className={small}>In test mode, use Razorpay's test card 4111 1111 1111 1111 (any future date, any CVV) or test UPI success@razorpay.</p>}
      </section>
      {msg && <p role="status" className="text-sm">{msg}</p>}
      {st.payments.length > 0 && (
        <section aria-label="Payments" className={card}>
          <h2 className="mb-1 font-semibold">Payments</h2>
          <table className="w-full text-left text-sm"><tbody>{st.payments.map((p) => (
            <tr key={p.id} className="border-t border-stone-100 dark:border-stone-800">
              <td className="py-1">{dateText(p.paidAt ?? p.createdAt)}</td><td>{p.plan === 'pro' ? 'Pro' : `School (${p.seats} seats)`}</td><td>{rupees(p.amount)}</td>
              <td>{p.status === 'paid' ? '✅ paid' : p.status === 'created' ? 'not completed' : 'failed'}{p.testMode ? ' · test' : ''}</td><td className={small}>{p.paymentId ?? p.orderId}</td>
            </tr>
          ))}</tbody></table>
        </section>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// School

function ClassDetail({ id, onClose, onChanged }) {
  const [c, setC] = useState(null);
  const [msg, setMsg] = useState('');
  useEffect(() => { api(`/api/school/classes/${id}`).then((r) => setC(r.class)).catch((e) => setMsg(e.message)); }, [id]);
  if (!c) return <p className={small}>{msg || 'Loading…'}</p>;
  return (
    <section aria-label={`Class ${c.name}`} className={`${card} space-y-2`}>
      <div className="flex items-center gap-2"><h3 className="font-semibold">{c.name}</h3><span className={small}>{c.subject}</span>
        <button type="button" className="ml-auto text-xs underline" onClick={onClose}>Close</button></div>
      <p className="text-sm">Class code: <b className="font-mono text-lg tracking-widest">{c.code}</b> <span className={small}>(students enter it under Grow → School)</span></p>
      <p className={small}>You see how much each student uses Lumen, never their chats.</p>
      {c.studentsList.length === 0 ? <p className={empty}>No students yet.</p> : (
        <table aria-label="Students" className="w-full text-left text-sm">
          <thead><tr className={small}><th className="py-1">Student</th><th>Today</th><th>7 days</th><th>Active days</th><th>30 days</th><th /></tr></thead>
          <tbody>{c.studentsList.map((s) => (
            <tr key={s.id} className="border-t border-stone-100 dark:border-stone-800">
              <td className="py-1">{s.name}</td><td>{s.today}</td><td>{s.week}</td><td>{s.activeDays}/7</td><td>{s.month}</td>
              <td><button type="button" className="text-xs text-red-600" aria-label={`Remove ${s.name}`} onClick={async () => { if (window.confirm(`Remove ${s.name} from ${c.name}?`)) { try { setC((await api(`/api/school/classes/${id}/students/${s.id}`, { method: 'DELETE' })).class); onChanged(); } catch (err) { setMsg(err.message); } } }}>Remove</button></td>
            </tr>
          ))}</tbody>
        </table>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={chip} onClick={() => download(`/api/school/classes/${id}/report.csv?days=30`, `${c.name}-usage.csv`).catch((e) => setMsg(e.message))}>⬇ Usage report (CSV, 30 days)</button>
        {c.chatId && <a href={`/?chat=${c.chatId}`} className={chip}>💬 Open the class room</a>}
      </div>
      {msg && <p role="alert" className="text-xs text-red-600">{msg}</p>}
    </section>
  );
}

export function SchoolTab() {
  const [insts, setInsts] = useState([]);
  const [classes, setClasses] = useState([]);
  const [mine, setMine] = useState([]);
  const [billing, setBilling] = useState(null);
  const [open, setOpen] = useState(null);
  const [report, setReport] = useState(null);
  const [f, setF] = useState({ instName: '', kind: 'school', teacherCode: '', className: '', subject: '', institutionId: '', joinCode: '', seats: 30 });
  const [msg, setMsg] = useState('');
  const load = useCallback(() => {
    api('/api/school/institutions').then((r) => setInsts(r.institutions)).catch(() => {});
    api('/api/school/classes').then((r) => setClasses(r.classes)).catch(() => {});
    api('/api/school/my-classes').then((r) => setMine(r.classes)).catch(() => {});
    api('/api/billing').then(setBilling).catch(() => {});
  }, []);
  useEffect(() => { load(); }, [load]);
  const run = (fn) => async (e) => { e?.preventDefault?.(); setMsg(''); try { await fn(); load(); } catch (err) { setMsg(err.message); } };
  return (
    <div className="space-y-3">
      <section aria-label="Student" className={`${card} space-y-2`}>
        <h2 className="font-semibold">🎒 I am a student</h2>
        <form onSubmit={run(async () => { const r = await api('/api/school/join', { method: 'POST', body: { code: f.joinCode } }); setMsg(`Joined ${r.class.name}.`); setF((x) => ({ ...x, joinCode: '' })); })} className="flex gap-2">
          <input aria-label="Class code" required minLength={4} maxLength={20} value={f.joinCode} onChange={(e) => setF({ ...f, joinCode: e.target.value })} placeholder="Class code from your teacher" className={`${input} font-mono uppercase`} />
          <Button type="submit">Join</Button>
        </form>
        {mine.length > 0 && <ul aria-label="My classes" className="space-y-1 text-sm">{mine.map((c) => (
          <li key={c.id} className="flex items-center gap-2"><b>{c.name}</b><span className={small}>{c.subject}{c.teacher ? ` · ${c.teacher}` : ''}{c.institution ? ` · ${c.institution}` : ''}</span>
            {c.chatId && <a href={`/?chat=${c.chatId}`} className="ml-auto text-xs underline">Class room</a>}
            <button type="button" className="text-xs text-red-600" onClick={run(async () => { if (window.confirm(`Leave ${c.name}?`)) await api(`/api/school/classes/${c.id}/leave`, { method: 'POST' }); })}>Leave</button></li>
        ))}</ul>}
      </section>

      <section aria-label="Teacher" className={`${card} space-y-3`}>
        <h2 className="font-semibold">🧑‍🏫 I am a teacher</h2>
        <form onSubmit={run(async () => { await api('/api/school/classes', { method: 'POST', body: { name: f.className, subject: f.subject, institutionId: f.institutionId || null } }); setF((x) => ({ ...x, className: '', subject: '' })); })} className="grid gap-2 sm:grid-cols-4">
          <input aria-label="Class name" required maxLength={80} value={f.className} onChange={(e) => setF({ ...f, className: e.target.value })} placeholder="Class, e.g. Class 9 B" className={input} />
          <input aria-label="Class subject" maxLength={80} value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} placeholder="Subject" className={input} />
          <select aria-label="Institution" value={f.institutionId} onChange={(e) => setF({ ...f, institutionId: e.target.value })} className={input}><option value="">No institution</option>{insts.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</select>
          <Button type="submit">Make the class</Button>
        </form>
        {classes.length > 0 && <ul aria-label="My teaching classes" className="space-y-1 text-sm">{classes.map((c) => (
          <li key={c.id} className="flex items-center gap-2"><button type="button" className="font-medium underline" onClick={() => setOpen(c.id)}>{c.name}</button>
            <span className={small}>{c.subject}{c.institution ? ` · ${c.institution}` : ''} · {c.students} student(s) · code <span className="font-mono">{c.code}</span></span>
            <button type="button" className="ml-auto text-xs text-red-600" onClick={run(async () => { if (window.confirm(`Delete ${c.name}? Students leave its room.`)) await api(`/api/school/classes/${c.id}`, { method: 'DELETE' }); })}>Delete</button></li>
        ))}</ul>}
        {open && <ClassDetail id={open} onClose={() => setOpen(null)} onChanged={load} />}

        <h3 className="pt-2 font-medium">🏫 Institution</h3>
        <div className="grid gap-2 sm:grid-cols-2">
          <form onSubmit={run(async () => { await api('/api/school/institutions', { method: 'POST', body: { name: f.instName, kind: f.kind } }); setF((x) => ({ ...x, instName: '' })); })} className="flex gap-2">
            <input aria-label="Institution name" required minLength={2} maxLength={120} value={f.instName} onChange={(e) => setF({ ...f, instName: e.target.value })} placeholder="School / college name" className={input} />
            <select aria-label="Kind" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })} className={`${input} w-32`}><option value="school">School</option><option value="college">College</option><option value="coaching">Coaching</option><option value="other">Other</option></select>
            <Button type="submit">Set up</Button>
          </form>
          <form onSubmit={run(async () => { await api('/api/school/institutions/join', { method: 'POST', body: { code: f.teacherCode } }); setF((x) => ({ ...x, teacherCode: '' })); })} className="flex gap-2">
            <input aria-label="Teacher code" required minLength={4} maxLength={20} value={f.teacherCode} onChange={(e) => setF({ ...f, teacherCode: e.target.value })} placeholder="Teacher code (join a school)" className={`${input} font-mono uppercase`} />
            <Button type="submit" variant="outline">Join</Button>
          </form>
        </div>
        {insts.map((i) => (
          <div key={i.id} aria-label={i.name} className="rounded-lg bg-stone-50 p-3 text-sm dark:bg-stone-950">
            <p><b>{i.name}</b> <span className={small}>{i.kind} · {i.teachers.length} teacher(s) · {i.classes} class(es) · {i.students} student(s)</span></p>
            {i.isOwner && <p className={small}>Teacher code: <span className="font-mono text-sm">{i.teacherCode}</span> (other teachers join with it)</p>}
            <p className={small}>{i.planUntil ? `🏫 School plan until ${dateText(i.planUntil)} (${i.seats} seats)` : 'Free: students have the normal daily limit.'}</p>
            {i.isOwner && (
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <button type="button" className={chip} onClick={run(async () => setReport((await api(`/api/school/institutions/${i.id}/report`)).report))}>📊 Report</button>
                {billing?.configured && (
                  <>
                    <input aria-label="Seats" type="number" min={5} max={2000} value={f.seats} onChange={(e) => setF({ ...f, seats: e.target.value })} className={`${input} w-20`} />
                    <button type="button" className={chip} onClick={run(() => new Promise((resolve, reject) => checkout({ plan: 'school', institutionId: i.id, seats: Number(f.seats) }, { onPaid: () => { setMsg('🏫 School plan is on.'); resolve(); }, onError: (m) => reject(new Error(m)) }).catch(reject)))}>
                      Buy school plan: {rupees(Number(f.seats) * billing.plans.school.seatAmount)} / {billing.plans.school.days} days{billing.testMode ? ' (test)' : ''}
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        ))}
        {report && (
          <section aria-label="Institution report" className="rounded-lg border border-stone-200 p-3 text-sm dark:border-stone-800">
            <div className="flex"><b>{report.name}</b><button type="button" className="ml-auto text-xs underline" onClick={() => setReport(null)}>Close</button></div>
            <p>{report.students} student(s) · {report.activeToday} active today · {report.messagesWeek} messages in 7 days</p>
            <ul className="list-disc pl-5">{report.classes.map((c) => <li key={c.id}>{c.name} ({c.teacher}): {c.students} student(s), {c.messagesWeek} messages this week</li>)}</ul>
          </section>
        )}
      </section>
      {msg && <p role="status" className="text-sm">{msg}</p>}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Creator personas

export function CreatorsTab() {
  const { user } = useAuth();
  const [q, setQ] = useState({ sort: 'featured', category: '', q: '' });
  const [list, setList] = useState(null);
  const [mine, setMine] = useState([]);
  const [msg, setMsg] = useState('');
  const loadGallery = useCallback(() => api(`/api/creators/gallery?${new URLSearchParams(q)}`).then((r) => setList(r.personas)).catch((e) => setMsg(e.message)), [q]);
  const loadMine = useCallback(() => api('/api/creators/me').then((r) => setMine(r.personas)).catch(() => {}), []);
  useEffect(() => { loadGallery(); }, [loadGallery]);
  useEffect(() => { loadMine(); }, [loadMine]);
  const run = async (fn, ok) => { setMsg(''); try { await fn(); if (ok) setMsg(ok); loadGallery(); loadMine(); } catch (err) { setMsg(err.message); } };
  const admin = user?.role === 'admin';
  return (
    <div className="space-y-3">
      <section aria-label="Persona gallery" className={`${card} space-y-2`}>
        <h2 className="font-semibold">✨ Personas made by people</h2>
        <div className="flex flex-wrap gap-2">
          <select aria-label="Sort" value={q.sort} onChange={(e) => setQ({ ...q, sort: e.target.value })} className={`${input} w-36`}><option value="featured">Featured</option><option value="popular">Most added</option><option value="new">Newest</option></select>
          <select aria-label="Category" value={q.category} onChange={(e) => setQ({ ...q, category: e.target.value })} className={`${input} w-36`}><option value="">All</option>{['general', 'casual', 'professional', 'creative', 'study'].map((c) => <option key={c} value={c}>{c}</option>)}</select>
          <input aria-label="Search personas" value={q.q} onChange={(e) => setQ({ ...q, q: e.target.value })} placeholder="Search" className={`${input} w-48`} />
        </div>
        {list === null ? <p className={small}>Loading…</p> : list.length === 0 ? <p className={empty}>Nothing here yet. Publish one of yours below!</p> : (
          <ul className="grid gap-2 sm:grid-cols-2">{list.map((p) => (
            <li key={p.id} aria-label={p.name} className="rounded-lg border border-stone-200 p-3 text-sm dark:border-stone-800">
              <p className="font-medium">{p.featured && '⭐ '}{p.emoji} {p.name}</p>
              <p>{p.description}</p>
              <p className={small}>by {p.creator} · {p.copies} added · {p.chats} chats · {p.category}</p>
              <div className="mt-1 flex flex-wrap gap-2">
                <button type="button" className={chip} onClick={() => run(() => api(`/api/creators/personas/${p.id}/copy`, { method: 'POST' }), `Added “${p.name}” to your personas.`)}>➕ Add to my personas</button>
                {admin && <button type="button" className={chip} onClick={() => run(() => api(`/api/creators/admin/personas/${p.id}`, { method: 'PATCH', body: { featured: !p.featured } }))}>{p.featured ? 'Unfeature' : '⭐ Feature'}</button>}
                {admin && <button type="button" className={`${chip} text-red-600`} onClick={() => run(() => api(`/api/creators/admin/personas/${p.id}`, { method: 'PATCH', body: { published: false } }))}>Unpublish</button>}
              </div>
            </li>
          ))}</ul>
        )}
      </section>
      {msg && <p role="status" className="text-sm">{msg}</p>}
      <section aria-label="My personas" className={`${card} space-y-2`}>
        <h2 className="font-semibold">🎨 My personas</h2>
        {mine.length === 0 ? <p className={small}>Make a persona first (chat header → persona), then publish it here.</p> : (
          <ul className="space-y-2">{mine.map((p) => (
            <li key={p.id} aria-label={`My ${p.name}`} className="rounded-lg bg-stone-50 p-3 text-sm dark:bg-stone-950">
              <div className="flex items-center gap-2"><b>{p.emoji} {p.name}</b>{p.featured && <span className="text-xs">⭐ featured</span>}
                <label className="ml-auto flex items-center gap-1 text-xs"><input type="checkbox" aria-label={`Publish ${p.name}`} checked={p.published} onChange={(e) => run(() => api(`/api/creators/personas/${p.id}/publish`, { method: 'POST', body: { published: e.target.checked } }))} /> Published</label></div>
              <p className={small}>{p.copies} added · {p.chats} chats · {p.replies30} replies in 30 days</p>
              <Bars days={p.days} field="replies" label={`${p.name}: replies in the last 14 days`} />
            </li>
          ))}</ul>
        )}
      </section>
    </div>
  );
}
