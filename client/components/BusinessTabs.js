'use client';
import { dateLocale, numLocale } from '@/lib/format';
// Phase X: growth and business — website widgets, plans (Razorpay, test mode), school plan
// (institutions, classes, usage reports), creator personas (gallery, copies, stats).
// Each tab: what you set up on the left, what it made (or what is on offer) on the right.
import { useCallback, useEffect, useState } from 'react';
import { Building2, Check, Crown, GraduationCap, MessageCircle, Palette, School, Search, Sparkles, Users } from 'lucide-react';
import { api, API_URL, getToken } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { Button, cn } from '@/components/ui';
import { ExampleCard, Examples, Panel, SectionHead, StageEmpty, ToolLayout, field, fieldLabel, muted, tile } from './ToolKit';

const box = 'rounded-2xl border border-line bg-surface-2 p-5 shadow-xs';
const select = field.replace('w-full ', '');
const chip = 'inline-flex items-center gap-1 rounded-lg border border-line bg-surface-1 px-2.5 py-1 text-xs text-ink-2 transition hover:border-lumen-500/50 hover:text-ink';
const rupees = (paise) => `₹${(paise / 100).toLocaleString(numLocale())}`;
const dateText = (d) => new Date(d).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short', year: 'numeric' });

function Bars({ days, field: key = 'messages', label }) {
  const max = Math.max(1, ...days.map((d) => d[key]));
  return (
    <div role="img" aria-label={label} className="flex h-12 items-end gap-0.5">
      {days.map((d) => <span key={d.day} title={`${d.day}: ${d[key]}`} className="flex-1 rounded-sm bg-lumen-500" style={{ height: `${Math.max(d[key] ? 8 : 2, (d[key] / max) * 100)}%`, opacity: d[key] ? 1 : 0.2 }} />)}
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
    <li aria-label={w.name} className={cn(tile, 'space-y-3', !w.active && 'opacity-60')}>
      <div className="flex items-center gap-2">
        <span className="h-4 w-4 shrink-0 rounded-full ring-2 ring-surface-1" style={{ background: w.color }} />
        <b className="min-w-0 truncate text-ink">{w.name}</b>
        <span className={cn(muted, 'tabular')}>{w.today} / {w.dailyCap} today</span>
        <label className="ml-auto flex items-center gap-1 text-xs text-ink-2"><input type="checkbox" className="accent-lumen-600" checked={w.active} onChange={(e) => run(async () => onChange((await api(`/api/widgets/${w.id}`, { method: 'PATCH', body: { active: e.target.checked } })).widget))} /> On</label>
      </div>
      <p className={muted}>Works on: {w.origins.join(', ')}</p>
      <Bars days={w.days} label={`${w.name}: messages in the last 14 days`} />
      <label className="block text-xs text-ink-2">Paste this just before &lt;/body&gt; on your website:
        <textarea aria-label={`Snippet for ${w.name}`} readOnly rows={2} value={w.snippet} className={`${field} mt-1 font-mono text-xs`} onFocus={(e) => e.target.select()} />
      </label>
      <p className={muted}>Something already in the bottom-right corner? Add <code>data-position=&quot;left&quot;</code> to the script tag.</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={chip} onClick={() => run(async () => { await navigator.clipboard.writeText(w.snippet); setCopied(true); setTimeout(() => setCopied(false), 1500); })}>{copied ? '✓ Copied' : '📋 Copy snippet'}</button>
        <button type="button" className={chip} onClick={() => { if (window.confirm('Make a new key? The snippet already on your website will stop working.')) run(async () => onChange((await api(`/api/widgets/${w.id}/key`, { method: 'POST' })).widget)); }}>🔑 New key</button>
        <button type="button" className={cn(chip, 'text-danger')} onClick={() => { if (window.confirm(`Delete “${w.name}”?`)) run(async () => { await api(`/api/widgets/${w.id}`, { method: 'DELETE' }); onRemove(w.id); }); }}>Delete</button>
      </div>
      {msg && <p role="alert" className="text-xs text-danger">{msg}</p>}
    </li>
  );
}

// How the widget looks on a website: built from what is typed in the form, so it changes as you type.
function WidgetPreview({ name, greeting, color }) {
  return (
    <div className="relative min-h-[18rem] overflow-hidden rounded-2xl border border-line bg-surface-1 p-5">
      <div aria-hidden className="space-y-2 opacity-40">
        <div className="h-3 w-1/3 rounded bg-ink/20" /><div className="h-2 w-2/3 rounded bg-ink/10" /><div className="h-2 w-1/2 rounded bg-ink/10" />
        <div className="mt-4 grid grid-cols-3 gap-2"><div className="h-16 rounded bg-ink/10" /><div className="h-16 rounded bg-ink/10" /><div className="h-16 rounded bg-ink/10" /></div>
      </div>
      <div className="absolute bottom-5 right-5 w-64 overflow-hidden rounded-2xl border border-line bg-surface-2 shadow-lg">
        <p className="px-3 py-2 text-sm font-semibold text-white" style={{ background: color }}>{name || 'Your widget'}</p>
        <p className="m-3 w-fit max-w-[90%] rounded-2xl bg-surface-1 px-3 py-1.5 text-sm text-ink-2">{greeting || 'Hello! How can I help?'}</p>
        <p className="mx-3 mb-3 rounded-lg border border-line px-2.5 py-1.5 text-xs text-ink-3">Type a question…</p>
      </div>
    </div>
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
  const controls = (
    <Panel as="form" onSubmit={create} aria-label="New widget" title="A chat box for your website" Icon={MessageCircle}>
      <div className="space-y-3">
        <p className={muted}>It answers your visitors with one of your personas and your own documents (PDFs you added in chats). Each visitor message uses one of your daily messages; the daily cap keeps it in check.</p>
        <input aria-label="Widget name" required maxLength={60} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Name, e.g. Mita Sarees help" className={field} />
        <select aria-label="Persona" value={f.personaId} onChange={(e) => setF({ ...f, personaId: e.target.value })} className={field}>
          <option value="">Lumen's own voice</option>{personas.map((p) => <option key={p.id} value={p.id}>{p.emoji} {p.name}</option>)}
        </select>
        <textarea aria-label="Website addresses" required rows={2} value={f.origins} onChange={(e) => setF({ ...f, origins: e.target.value })} placeholder="Website address(es) it will be on, e.g. https://mitasarees.in" className={field} />
        <input aria-label="Greeting" maxLength={200} value={f.greeting} onChange={(e) => setF({ ...f, greeting: e.target.value })} placeholder="Greeting (optional), e.g. Namaskar! Ask about our sarees." className={field} />
        {docs.length > 0 && (
          <fieldset><legend className={fieldLabel}>Answer from these documents (up to 5)</legend>
            <div className="flex flex-wrap gap-2">{docs.map((d) => <label key={d.id} className={chip}><input type="checkbox" className="accent-lumen-600" checked={f.documentIds.includes(d.id)} onChange={() => toggleDoc(d.id)} />{d.name}</label>)}</div>
          </fieldset>
        )}
        <div className="flex items-end gap-3">
          <label className="block"><span className={fieldLabel}>Colour</span><input aria-label="Colour" type="color" value={f.color} onChange={(e) => setF({ ...f, color: e.target.value })} className="h-10 w-14 cursor-pointer rounded-lg border border-line bg-surface-1 p-1" /></label>
          <label className="block flex-1"><span className={fieldLabel}>Daily cap</span><input aria-label="Daily cap" type="number" min={1} max={1000} value={f.dailyCap} onChange={(e) => setF({ ...f, dailyCap: e.target.value })} className={field} /></label>
        </div>
        <Button type="submit" className="w-full" disabled={busy}>Make the widget</Button>
        {msg && <p role="alert" className="text-sm text-danger">{msg}</p>}
      </div>
    </Panel>
  );
  return (
    <ToolLayout controls={controls}>
      {list === null ? <p className={muted}>Loading…</p> : list.length === 0 ? (
        <>
          <section aria-label="Preview">
            <SectionHead title="Preview"><span className={muted}>Changes as you type</span></SectionHead>
            <WidgetPreview name={f.name} greeting={f.greeting} color={f.color} />
          </section>
          <Examples title="What you paste on your site" note="Your own snippet appears here once the widget is made.">
            <ExampleCard className="font-mono text-xs text-ink-2">&lt;script src=&quot;https://…/widget.js&quot; data-key=&quot;wk_…&quot; async&gt;&lt;/script&gt;</ExampleCard>
          </Examples>
        </>
      ) : (
        <section aria-label="Your widgets">
          <SectionHead title="Your widgets" count={list.length} />
          <ul className="grid items-start gap-3 xl:grid-cols-2">{list.map((w) => <WidgetCard key={w.id} w={w} onChange={(n) => setList((l) => l.map((x) => (x.id === n.id ? n : x)))} onRemove={(id) => setList((l) => l.filter((x) => x.id !== id))} />)}</ul>
        </section>
      )}
    </ToolLayout>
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
  if (!st) return <p className={muted}>{msg || 'Loading…'}</p>;
  const pro = st.plans.pro;
  const school = st.plans.school;
  const tier = st.current.tier;
  const controls = (
    <>
      <section aria-label="Your plan" className={box}>
        <p className={fieldLabel}>Your plan</p>
        <p className="text-2xl font-semibold tracking-[-0.02em] text-ink">{tier === 'pro' ? '⭐ Pro' : tier === 'school' ? '🏫 School plan' : 'Free'}</p>
        <p className={cn(muted, 'mt-1')}>{st.current.until ? <> until {dateText(st.current.until)}</> : ' No end date: free stays free.'}</p>
      </section>
      {!st.configured && (
        <p role="note" className="rounded-2xl border border-warning/30 bg-warning/[0.08] p-4 text-sm text-ink-2">
          {st.blockedLive ? 'This server has live Razorpay keys but live payments are switched off (test mode only).' : 'Payments are not set up on this server yet: the owner needs to add Razorpay test keys.'}
        </p>
      )}
      {msg && <p role="status" className="rounded-xl border border-line bg-surface-2 px-4 py-2.5 text-sm text-ink-2">{msg}</p>}
    </>
  );
  return (
    <ToolLayout controls={controls}>
      <div className="grid items-stretch gap-4 lg:grid-cols-2">
        <section aria-label="Lumen Pro" className={cn(box, 'flex flex-col gap-3 border-lumen-500/40 ring-1 ring-lumen-500/20')}>
          <div className="flex flex-wrap items-center gap-2"><Crown aria-hidden className="h-5 w-5 text-lumen-600 dark:text-lumen-400" /><h2 className="text-lg font-semibold text-ink">⭐ {pro.name}</h2>
            {st.configured && st.testMode && <span className="rounded-full bg-info/15 px-2 py-0.5 text-xs text-info">🧪 Test mode: no real money</span>}</div>
          <p className="tabular text-3xl font-semibold tracking-[-0.03em] text-ink">{rupees(pro.amount)} <span className="text-sm font-normal text-ink-3">for {pro.days} days</span></p>
          <ul className="space-y-1.5 text-sm text-ink-2">{pro.benefits.map((b) => <li key={b} className="flex gap-2"><Check aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-success" />{b}</li>)}</ul>
          <div className="mt-auto space-y-2 pt-2">
            <Button className="w-full" onClick={buy} disabled={!st.configured || busy}>{busy ? 'Opening checkout…' : tier === 'pro' ? 'Add 30 more days' : 'Get Pro'}</Button>
            {st.configured && st.testMode && <p className={muted}>In test mode, use Razorpay's test card 4111 1111 1111 1111 (any future date, any CVV) or test UPI success@razorpay.</p>}
          </div>
        </section>
        <section aria-label="School plan" className={cn(box, 'flex flex-col gap-3')}>
          <div className="flex items-center gap-2"><School aria-hidden className="h-5 w-5 text-lumen-600 dark:text-lumen-400" /><h2 className="text-lg font-semibold text-ink">🏫 {school.name}</h2></div>
          <p className="tabular text-3xl font-semibold tracking-[-0.03em] text-ink">{rupees(school.seatAmount)} <span className="text-sm font-normal text-ink-3">a student, for {school.days} days</span></p>
          <ul className="space-y-1.5 text-sm text-ink-2">{school.benefits.map((b) => <li key={b} className="flex gap-2"><Check aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-success" />{b}</li>)}</ul>
          <p className={cn(muted, 'mt-auto pt-2')}>Bought by the person who set up the school, under the School tab.</p>
        </section>
      </div>
      {st.payments.length > 0 ? (
        <section aria-label="Payments" className={box}>
          <SectionHead title="Payments" count={st.payments.length} />
          <div className="overflow-x-auto"><table className="w-full text-left text-sm text-ink-2"><tbody>{st.payments.map((p) => (
            <tr key={p.id} className="border-t border-line">
              <td className="py-2">{dateText(p.paidAt ?? p.createdAt)}</td><td>{p.plan === 'pro' ? 'Pro' : `School (${p.seats} seats)`}</td><td className="tabular text-ink">{rupees(p.amount)}</td>
              <td>{p.status === 'paid' ? '✅ paid' : p.status === 'created' ? 'not completed' : 'failed'}{p.testMode ? ' · test' : ''}</td><td className={muted}>{p.paymentId ?? p.orderId}</td>
            </tr>
          ))}</tbody></table></div>
        </section>
      ) : <p className={muted}>No payments yet. Receipts show here after you pay.</p>}
    </ToolLayout>
  );
}

// ---------------------------------------------------------------------------------------------
// School

function ClassDetail({ id, onClose, onChanged }) {
  const [c, setC] = useState(null);
  const [msg, setMsg] = useState('');
  useEffect(() => { api(`/api/school/classes/${id}`).then((r) => setC(r.class)).catch((e) => setMsg(e.message)); }, [id]);
  if (!c) return <p className={muted}>{msg || 'Loading…'}</p>;
  return (
    <section aria-label={`Class ${c.name}`} className={cn(box, 'space-y-3')}>
      <div className="flex items-center gap-2"><h3 className="text-lg font-semibold text-ink">{c.name}</h3><span className={muted}>{c.subject}</span>
        <button type="button" className="ml-auto text-xs text-ink-2 underline" onClick={onClose}>Close</button></div>
      <p className="text-sm text-ink-2">Class code: <b className="font-mono text-lg tracking-widest text-ink">{c.code}</b> <span className={muted}>(students enter it under Grow → School)</span></p>
      <p className={muted}>You see how much each student uses Lumen, never their chats.</p>
      {c.studentsList.length === 0 ? <p className="empty-state compact">No students yet.</p> : (
        <div className="overflow-x-auto"><table aria-label="Students" className="w-full text-left text-sm text-ink-2">
          <thead><tr className="text-xs text-ink-3"><th className="py-1.5">Student</th><th>Today</th><th>7 days</th><th>Active days</th><th>30 days</th><th /></tr></thead>
          <tbody>{c.studentsList.map((s) => (
            <tr key={s.id} className="border-t border-line">
              <td className="py-2 text-ink">{s.name}</td><td className="tabular">{s.today}</td><td className="tabular">{s.week}</td><td className="tabular">{s.activeDays}/7</td><td className="tabular">{s.month}</td>
              <td><button type="button" className="text-xs text-danger hover:underline" aria-label={`Remove ${s.name}`} onClick={async () => { if (window.confirm(`Remove ${s.name} from ${c.name}?`)) { try { setC((await api(`/api/school/classes/${id}/students/${s.id}`, { method: 'DELETE' })).class); onChanged(); } catch (err) { setMsg(err.message); } } }}>Remove</button></td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={chip} onClick={() => download(`/api/school/classes/${id}/report.csv?days=30`, `${c.name}-usage.csv`).catch((e) => setMsg(e.message))}>⬇ Usage report (CSV, 30 days)</button>
        {c.chatId && <a href={`/?chat=${c.chatId}`} className={chip}>💬 Open the class room</a>}
      </div>
      {msg && <p role="alert" className="text-xs text-danger">{msg}</p>}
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
  const controls = (
    <>
      <section aria-label="Student" className={box}>
        <h2 className="mb-3 flex items-center gap-2 font-semibold text-ink"><GraduationCap aria-hidden className="h-4 w-4 text-lumen-600 dark:text-lumen-400" />I am a student</h2>
        <form onSubmit={run(async () => { const r = await api('/api/school/join', { method: 'POST', body: { code: f.joinCode } }); setMsg(`Joined ${r.class.name}.`); setF((x) => ({ ...x, joinCode: '' })); })} className="flex gap-2">
          <input aria-label="Class code" required minLength={4} maxLength={20} value={f.joinCode} onChange={(e) => setF({ ...f, joinCode: e.target.value })} placeholder="Class code from your teacher" className={`${field} min-w-0 flex-1 font-mono uppercase`} />
          <Button type="submit">Join</Button>
        </form>
        {mine.length > 0 && <ul aria-label="My classes" className="mt-3 divide-y divide-line text-sm">{mine.map((c) => (
          <li key={c.id} className="flex flex-wrap items-center gap-2 py-2"><b className="text-ink">{c.name}</b><span className={muted}>{c.subject}{c.teacher ? ` · ${c.teacher}` : ''}{c.institution ? ` · ${c.institution}` : ''}</span>
            {c.chatId && <a href={`/?chat=${c.chatId}`} className="ml-auto text-xs text-ink-2 underline">Class room</a>}
            <button type="button" className="text-xs text-danger" onClick={run(async () => { if (window.confirm(`Leave ${c.name}?`)) await api(`/api/school/classes/${c.id}/leave`, { method: 'POST' }); })}>Leave</button></li>
        ))}</ul>}
      </section>

      <section aria-label="Teacher" className={box}>
        <h2 className="mb-3 flex items-center gap-2 font-semibold text-ink"><Users aria-hidden className="h-4 w-4 text-lumen-600 dark:text-lumen-400" />I am a teacher</h2>
        <form onSubmit={run(async () => { await api('/api/school/classes', { method: 'POST', body: { name: f.className, subject: f.subject, institutionId: f.institutionId || null } }); setF((x) => ({ ...x, className: '', subject: '' })); })} className="space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <input aria-label="Class name" required maxLength={80} value={f.className} onChange={(e) => setF({ ...f, className: e.target.value })} placeholder="Class, e.g. Class 9 B" className={field} />
            <input aria-label="Class subject" maxLength={80} value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} placeholder="Subject" className={field} />
          </div>
          <select aria-label="Institution" value={f.institutionId} onChange={(e) => setF({ ...f, institutionId: e.target.value })} className={field}><option value="">No institution</option>{insts.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</select>
          <Button type="submit" className="w-full">Make the class</Button>
        </form>
        <h3 className="mb-2 mt-5 flex items-center gap-2 text-sm font-semibold text-ink"><Building2 aria-hidden className="h-4 w-4 text-ink-3" />Institution</h3>
        <form onSubmit={run(async () => { await api('/api/school/institutions', { method: 'POST', body: { name: f.instName, kind: f.kind } }); setF((x) => ({ ...x, instName: '' })); })} className="flex gap-2">
          <input aria-label="Institution name" required minLength={2} maxLength={120} value={f.instName} onChange={(e) => setF({ ...f, instName: e.target.value })} placeholder="School / college name" className={`${field} min-w-0 flex-1`} />
          <select aria-label="Kind" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })} className={select}><option value="school">School</option><option value="college">College</option><option value="coaching">Coaching</option><option value="other">Other</option></select>
          <Button type="submit">Set up</Button>
        </form>
        <form onSubmit={run(async () => { await api('/api/school/institutions/join', { method: 'POST', body: { code: f.teacherCode } }); setF((x) => ({ ...x, teacherCode: '' })); })} className="mt-2 flex gap-2">
          <input aria-label="Teacher code" required minLength={4} maxLength={20} value={f.teacherCode} onChange={(e) => setF({ ...f, teacherCode: e.target.value })} placeholder="Teacher code (join a school)" className={`${field} min-w-0 flex-1 font-mono uppercase`} />
          <Button type="submit" variant="outline">Join</Button>
        </form>
      </section>
      {msg && <p role="status" className="rounded-xl border border-line bg-surface-2 px-4 py-2.5 text-sm text-ink-2">{msg}</p>}
    </>
  );
  const nothing = classes.length === 0 && insts.length === 0 && !open;
  return (
    <ToolLayout controls={controls}>
      {nothing && <StageEmpty Icon={School} title="Bring your class to Lumen." body="Make a class and share its code. Students join with the code and get a class room; you see how much each one uses Lumen, never their chats. A school can buy a plan for every student." />}
      {classes.length > 0 && (
        <section aria-label="Teaching">
          <SectionHead title="My classes (teaching)" count={classes.length} />
          <ul aria-label="My teaching classes" className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-3">{classes.map((c) => (
            <li key={c.id} className={cn(tile, open === c.id && 'border-lumen-500/50')}>
              <div className="flex items-start gap-2"><button type="button" className="min-w-0 flex-1 truncate text-left font-semibold text-ink hover:underline" onClick={() => setOpen(c.id)}>{c.name}</button>
                <button type="button" className="text-xs text-danger" onClick={run(async () => { if (window.confirm(`Delete ${c.name}? Students leave its room.`)) await api(`/api/school/classes/${c.id}`, { method: 'DELETE' }); })}>Delete</button></div>
              <p className={muted}>{c.subject}{c.institution ? ` · ${c.institution}` : ''}</p>
              <p className="mt-2 text-sm text-ink-2">{c.students} student(s) · code <span className="font-mono text-ink">{c.code}</span></p>
            </li>
          ))}</ul>
        </section>
      )}
      {open && <ClassDetail id={open} onClose={() => setOpen(null)} onChanged={load} />}
      {insts.map((i) => (
        <div key={i.id} aria-label={i.name} className={cn(box, 'text-sm')}>
          <p className="flex flex-wrap items-baseline gap-2"><b className="text-base text-ink">{i.name}</b> <span className={muted}>{i.kind} · {i.teachers.length} teacher(s) · {i.classes} class(es) · {i.students} student(s)</span></p>
          {i.isOwner && <p className={cn(muted, 'mt-1')}>Teacher code: <span className="font-mono text-sm text-ink">{i.teacherCode}</span> (other teachers join with it)</p>}
          <p className={cn(muted, 'mt-1')}>{i.planUntil ? `🏫 School plan until ${dateText(i.planUntil)} (${i.seats} seats)` : 'Free: students have the normal daily limit.'}</p>
          {i.isOwner && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button type="button" className={chip} onClick={run(async () => setReport((await api(`/api/school/institutions/${i.id}/report`)).report))}>📊 Report</button>
              {billing?.configured && (
                <>
                  <input aria-label="Seats" type="number" min={5} max={2000} value={f.seats} onChange={(e) => setF({ ...f, seats: e.target.value })} className={`${select} w-24`} />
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
        <section aria-label="Institution report" className={cn(box, 'text-sm text-ink-2')}>
          <div className="flex"><b className="text-ink">{report.name}</b><button type="button" className="ml-auto text-xs underline" onClick={() => setReport(null)}>Close</button></div>
          <p className="mt-1">{report.students} student(s) · {report.activeToday} active today · {report.messagesWeek} messages in 7 days</p>
          <ul className="mt-2 list-disc pl-5">{report.classes.map((c) => <li key={c.id}>{c.name} ({c.teacher}): {c.students} student(s), {c.messagesWeek} messages this week</li>)}</ul>
        </section>
      )}
      {nothing && (
        <Examples title="What a teacher sees" note="Usage only: messages, never what was said.">
          <ExampleCard>
            <table className="w-full text-left text-sm text-ink-2"><thead><tr className="text-xs text-ink-3"><th className="py-1">Student</th><th>Today</th><th>7 days</th><th>Active days</th></tr></thead>
              <tbody><tr className="border-t border-line"><td className="py-1.5 text-ink">Riya P.</td><td>4</td><td>23</td><td>5/7</td></tr><tr className="border-t border-line"><td className="py-1.5 text-ink">Arnab S.</td><td>0</td><td>9</td><td>3/7</td></tr></tbody></table>
          </ExampleCard>
        </Examples>
      )}
    </ToolLayout>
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
  const controls = (
    <>
      <Panel title="Find a persona" Icon={Search}>
        <div className="space-y-2">
          <input aria-label="Search personas" value={q.q} onChange={(e) => setQ({ ...q, q: e.target.value })} placeholder="Search" className={field} />
          <div className="grid grid-cols-2 gap-2">
            <select aria-label="Sort" value={q.sort} onChange={(e) => setQ({ ...q, sort: e.target.value })} className={field}><option value="featured">Featured</option><option value="popular">Most added</option><option value="new">Newest</option></select>
            <select aria-label="Category" value={q.category} onChange={(e) => setQ({ ...q, category: e.target.value })} className={field}><option value="">All</option>{['general', 'casual', 'professional', 'creative', 'study'].map((c) => <option key={c} value={c}>{c}</option>)}</select>
          </div>
        </div>
      </Panel>
      <section aria-label="My personas" className={box}>
        <h2 className="mb-3 flex items-center gap-2 font-semibold text-ink"><Palette aria-hidden className="h-4 w-4 text-lumen-600 dark:text-lumen-400" />My personas</h2>
        {mine.length === 0 ? <p className={muted}>Make a persona first (chat header → persona), then publish it here.</p> : (
          <ul className="space-y-3">{mine.map((p) => (
            <li key={p.id} aria-label={`My ${p.name}`} className="rounded-xl border border-line bg-surface-1 p-3 text-sm">
              <div className="flex items-center gap-2"><b className="min-w-0 truncate text-ink">{p.emoji} {p.name}</b>{p.featured && <span className="text-xs">⭐ featured</span>}
                <label className="ml-auto flex items-center gap-1 text-xs text-ink-2"><input type="checkbox" className="accent-lumen-600" aria-label={`Publish ${p.name}`} checked={p.published} onChange={(e) => run(() => api(`/api/creators/personas/${p.id}/publish`, { method: 'POST', body: { published: e.target.checked } }))} /> Published</label></div>
              <p className={cn(muted, 'mt-1')}>{p.copies} added · {p.chats} chats · {p.replies30} replies in 30 days</p>
              <div className="mt-2"><Bars days={p.days} field="replies" label={`${p.name}: replies in the last 14 days`} /></div>
            </li>
          ))}</ul>
        )}
      </section>
      {msg && <p role="status" className="rounded-xl border border-line bg-surface-2 px-4 py-2.5 text-sm text-ink-2">{msg}</p>}
    </>
  );
  return (
    <ToolLayout controls={controls}>
      <section aria-label="Persona gallery">
        <SectionHead title="Personas made by people" count={list?.length || null} />
        {list === null ? <p className={muted}>Loading…</p> : list.length === 0 ? (
          <StageEmpty Icon={Sparkles} title="Nothing here yet. Publish one of yours!" body="A persona is Lumen with a name, a voice and a job: a board-exam coach, a recipe helper, a shop assistant. Published ones show here for everyone to add." />
        ) : (
          <ul className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(260px,1fr))]">{list.map((p) => (
            <li key={p.id} aria-label={p.name} className={cn(tile, 'flex flex-col text-sm')}>
              <p className="font-semibold text-ink">{p.featured && '⭐ '}{p.emoji} {p.name}</p>
              <p className="mt-1 text-ink-2">{p.description}</p>
              <p className={cn(muted, 'mt-2')}>by {p.creator} · {p.copies} added · {p.chats} chats · {p.category}</p>
              <div className="mt-auto flex flex-wrap gap-2 pt-3">
                <button type="button" className={chip} onClick={() => run(() => api(`/api/creators/personas/${p.id}/copy`, { method: 'POST' }), `Added “${p.name}” to your personas.`)}>➕ Add to my personas</button>
                {admin && <button type="button" className={chip} onClick={() => run(() => api(`/api/creators/admin/personas/${p.id}`, { method: 'PATCH', body: { featured: !p.featured } }))}>{p.featured ? 'Unfeature' : '⭐ Feature'}</button>}
                {admin && <button type="button" className={cn(chip, 'text-danger')} onClick={() => run(() => api(`/api/creators/admin/personas/${p.id}`, { method: 'PATCH', body: { published: false } }))}>Unpublish</button>}
              </div>
            </li>
          ))}</ul>
        )}
      </section>
      {list?.length === 0 && (
        <Examples title="What a published persona looks like">
          <ExampleCard className="max-w-sm">
            <p className="font-semibold text-ink">🍳 Tiffin Planner</p>
            <p className="mt-1 text-ink-2">Plans a week of school tiffins from what is in your kitchen, with a shopping list.</p>
            <p className={cn(muted, 'mt-2')}>by a parent · casual · 12 added</p>
          </ExampleCard>
        </Examples>
      )}
    </ToolLayout>
  );
}
