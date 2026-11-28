'use client';
import { clockOpts, dateLocale } from '@/lib/format';
// Admin: site switches (maintenance, announcement, feature flags), which features people use,
// and the timed-jobs queue.
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useSite } from '@/lib/site';
import { Button } from './ui';

const panel = 'rounded-xl border border-line bg-surface-2 p-4 text-sm';
const input = 'rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 dark:border-stone-700 dark:bg-stone-950';
const MODES = [['all', 'Everyone'], ['some', 'Some people'], ['admins', 'Admins only'], ['off', 'Off']];
const FEATURE_NAMES = {
  chat_message: 'Messages sent', regenerate: 'Regenerate', edit_question: 'Edit question', rating: 'Ratings', search: 'Search',
  translate: 'Translate', calendar: 'Add to calendar', pdf_upload: 'PDF uploads', room_invite: 'Room invites', room_join: 'Room joins',
  voice_input: 'Voice input', read_aloud: 'Read aloud', copy_reply: 'Copy reply', push_enabled: 'Push turned on', install_app: 'App installs',
};

function FlagRow({ flag, onSave }) {
  const [mode, setMode] = useState(flag.mode);
  const [percent, setPercent] = useState(flag.percent);
  const [emails, setEmails] = useState('');
  const [msg, setMsg] = useState('');
  const changed = mode !== flag.mode || percent !== flag.percent || Boolean(emails.trim());
  async function save() {
    setMsg('');
    try {
      let users = flag.users;
      if (mode === 'some' && emails.trim()) {
        const found = [];
        for (const email of emails.split(',').map((e) => e.trim().toLowerCase()).filter(Boolean)) {
          const r = await api(`/api/admin/users?q=${encodeURIComponent(email)}&limit=5`);
          const u = r.users.find((x) => x.email === email);
          if (!u) throw new Error(`No account with the email ${email}`);
          found.push(u.id);
        }
        users = [...new Set([...users, ...found])];
      }
      await onSave(flag.key, { mode, percent: Number(percent) || 0, users: mode === 'some' ? users : [] });
      setEmails('');
      setMsg('Saved');
    } catch (err) { setMsg(err.message); }
  }
  return (
    <tr className="border-t border-stone-100 align-top dark:border-stone-800">
      <td className="py-2 pr-3">{flag.label}<div className="font-mono text-[11px] text-stone-500">{flag.key}</div></td>
      <td className="py-2 pr-3">
        <select aria-label={`Who has ${flag.label}`} value={mode} onChange={(e) => setMode(e.target.value)} className={input}>
          {MODES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        {mode === 'some' && (
          <div className="mt-2 space-y-1.5">
            <label className="flex items-center gap-2 text-xs">Share of everyone
              <input type="number" min={0} max={100} value={percent} onChange={(e) => setPercent(Math.max(0, Math.min(100, Number(e.target.value))))} className={`${input} w-16`} aria-label={`Percent of people with ${flag.label}`} />%
            </label>
            <input value={emails} onChange={(e) => setEmails(e.target.value)} placeholder="Add people by email, comma separated" aria-label={`People to give ${flag.label}`} className={`${input} w-full text-xs`} />
            <div className="text-xs text-stone-500">{flag.users.length} chosen {flag.users.length === 1 ? 'person' : 'people'}</div>
          </div>
        )}
      </td>
      <td className="py-2 text-right">
        <Button variant="outline" disabled={!changed} onClick={save} className="px-2.5 py-1" aria-label={`Save ${flag.label}`}>Save</Button>
        {msg && <div className="mt-1 text-xs text-stone-500">{msg}</div>}
      </td>
    </tr>
  );
}

export default function AdminSite() {
  const { refresh } = useSite();
  const [s, setS] = useState(null);
  const [features, setFeatures] = useState(null);
  const [jobs, setJobs] = useState(null);
  const [maint, setMaint] = useState({ on: false, message: '' });
  const [ann, setAnn] = useState({ text: '', level: 'info' });
  const [msg, setMsg] = useState('');

  useEffect(() => {
    api('/api/admin/site').then((site) => {
      setS(site);
      setMaint({ on: site.maintenance?.on ?? false, message: site.maintenance?.message ?? '' });
      setAnn({ text: site.announcement?.text ?? '', level: site.announcement?.level ?? 'info' });
    }).catch((err) => setMsg(err.message));
    api('/api/admin/features?days=14').then(setFeatures).catch(() => {});
    api('/api/admin/jobs').then(setJobs).catch(() => {});
  }, []);

  const put = async (body, done) => {
    setMsg('');
    try {
      const site = await api('/api/admin/site', { method: 'PUT', body });
      setS(site);
      refresh();
      setMsg(done);
    } catch (err) { setMsg(err.message); }
  };

  if (!s) return <section className={panel}>{msg || 'Loading site settings…'}</section>;
  return (
    <section className="space-y-3" aria-label="Site settings">
      <h2 className="text-lg font-semibold">Site</h2>
      <div className="grid gap-3 md:grid-cols-2">
        <div className={panel}>
          <h3 className="mb-2 font-medium">Maintenance mode</h3>
          <p className="mb-2 text-xs text-stone-500">Everyone except admins sees a maintenance page and is disconnected.</p>
          <label className="mb-2 flex items-center gap-2"><input type="checkbox" checked={maint.on} onChange={(e) => setMaint({ ...maint, on: e.target.checked })} className="h-4 w-4 accent-lumen-500" aria-label="Maintenance on" /> On</label>
          <input value={maint.message} maxLength={300} onChange={(e) => setMaint({ ...maint, message: e.target.value })} placeholder="Message, e.g. Back at 6 pm" aria-label="Maintenance message" className={`${input} mb-2 w-full`} />
          <Button variant={maint.on ? 'danger' : 'outline'} onClick={() => {
            if (maint.on && !s.maintenance?.on && !window.confirm('Turn maintenance on? Everyone except admins will be signed out of live chats.')) return;
            put({ maintenance: maint }, maint.on ? 'Maintenance is on.' : 'Maintenance is off.');
          }}>Save maintenance</Button>
        </div>
        <div className={panel}>
          <h3 className="mb-2 font-medium">Announcement banner</h3>
          <p className="mb-2 text-xs text-stone-500">Shown at the top for everyone. People can close it; a new text shows again.</p>
          <textarea value={ann.text} maxLength={300} rows={2} onChange={(e) => setAnn({ ...ann, text: e.target.value })} placeholder="e.g. New: translate any reply with 🌐" aria-label="Announcement text" className={`${input} mb-2 w-full`} />
          <div className="flex flex-wrap gap-2">
            <select value={ann.level} onChange={(e) => setAnn({ ...ann, level: e.target.value })} aria-label="Announcement style" className={input}>
              <option value="info">Info</option><option value="success">Good news</option><option value="warning">Warning</option>
            </select>
            <Button variant="outline" onClick={() => put({ announcement: ann }, ann.text ? 'Announcement published.' : 'Announcement removed.')}>Publish</Button>
            {s.announcement?.text && <Button variant="ghost" onClick={() => { setAnn({ ...ann, text: '' }); put({ announcement: { text: '' } }, 'Announcement removed.'); }}>Remove</Button>}
          </div>
        </div>
      </div>
      {msg && <p role="status" className="text-sm">{msg}</p>}
      <div className={`${panel} overflow-x-auto`}>
        <h3 className="mb-1 font-medium">Features</h3>
        <p className="mb-2 text-xs text-stone-500">Switch a feature on for some people first (chosen people and/or a share of everyone), then for everyone.</p>
        <table className="w-full">
          <thead><tr className="text-left text-xs text-stone-500"><th className="pb-1">Feature</th><th className="pb-1">Who has it</th><th /></tr></thead>
          <tbody>{s.flags.map((f) => <FlagRow key={`${f.key}-${f.mode}-${f.percent}-${f.users.length}`} flag={f} onSave={(key, flag) => put({ flags: { [key]: flag } }, `${f.label}: saved.`)} />)}</tbody>
        </table>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <div className={panel}>
          <h3 className="mb-2 font-medium">What people use <span className="text-xs font-normal text-stone-500">(last 14 days)</span></h3>
          {!features ? <p className="text-stone-500">Loading…</p> : features.features.length === 0 ? <p className="text-stone-500">Nothing used yet.</p> : (
            <table className="w-full">
              <thead><tr className="text-left text-xs text-stone-500"><th>Feature</th><th className="text-right">Uses</th><th className="text-right">Today</th><th className="text-right">People</th></tr></thead>
              <tbody>{features.features.map((f) => (
                <tr key={f.feature} className="border-t border-stone-100 dark:border-stone-800"><td className="py-1">{FEATURE_NAMES[f.feature] ?? f.feature}</td><td className="text-right tabular-nums">{f.uses}</td><td className="text-right tabular-nums">{f.today}</td><td className="text-right tabular-nums">{f.people}</td></tr>
              ))}</tbody>
            </table>
          )}
        </div>
        <div className={panel}>
          <h3 className="mb-2 font-medium">Timed jobs</h3>
          {!jobs ? <p className="text-stone-500">Loading…</p> : (
            <>
              <p className="text-xs text-stone-500">{jobs.running ? `Checking every ${jobs.pollSeconds} s.` : 'The job loop is not running on this server.'} {jobs.nextRunAt ? `Next: ${new Date(jobs.nextRunAt).toLocaleString(dateLocale(), clockOpts())}` : 'Nothing scheduled.'}</p>
              {jobs.counts.length > 0 && <ul className="mt-2 space-y-0.5">{jobs.counts.map((c) => <li key={`${c.kind}-${c.status}`} className="flex justify-between"><span>{c.kind} · {c.status}</span><span className="tabular-nums">{c.count}</span></li>)}</ul>}
              {jobs.recentFailures.length > 0 && (
                <div className="mt-2"><div className="text-xs font-medium text-red-600">Recent failures</div>
                  <ul className="text-xs">{jobs.recentFailures.map((j) => <li key={j.id}>{j.kind}: {j.error}</li>)}</ul></div>
              )}
            </>
          )}
        </div>
      </div>
    </section>
  );
}
