'use client';
import { useEffect, useState } from 'react';
import { api, trackEvent } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { canSpeak, speak, voicesFor } from '@/lib/voice';
import { CreditsPanel } from './QuotaTools';
import { FamilyPanel, SecurityPanel } from './SecurityPanels';
import { AccessibilityPanel, AppearancePanel } from './AppearancePanels';
import { applyTheme } from '@/lib/theme';
import { Accessibility, Download, Bell, Bot, Brain, Code2, Gift, KeyRound, MessageSquareText, MessagesSquare, Mic, Palette, Settings2, Shield, UserRound, Users, X } from 'lucide-react';
import { Button, Field, cn } from './ui';
import { MemoryPanel, PersonasPanel } from './SettingsPanels';
import { AiKeyPanel, NotificationsPanel, PromptsPanel } from './SettingsExtra';
import { DevelopersPanel } from './DeveloperPanels';
import { ChatPrefsPanel, ProfilePanel, VoicePrefs } from './PreferencePanels';
import { DataPanel } from './AccountGates';
import { UI_LANGUAGES, useT } from '@/lib/i18n';
import { playSound, setSoundsOn, soundsOn } from '@/lib/delight';

const TABS = [['data', 'Your data'], ['profile', 'Profile'], ['general', 'General'], ['chat', 'Chat & formats'], ['appearance', 'Appearance'], ['accessibility', 'Accessibility'], ['security', 'Security'], ['family', 'Family & class'], ['earn', 'Earn messages'], ['voice', 'Voice'], ['personas', 'Personas'], ['memory', 'Memory'], ['prompts', 'Prompts'], ['notifications', 'Notifications'], ['aikey', 'AI key'], ['developers', 'Developers']];
// The rail groups the tabs (desktop); each tab gets an icon and a one-line description.
const TAB_META = {
  data: [Download, 'Download everything, or delete your account'],
  profile: [UserRound, 'Photo, name and the status line others see'], chat: [MessagesSquare, 'Layout, send key, reply length, number and date formats, home screen'],
  general: [Settings2, 'Theme, languages, how replies appear'], appearance: [Palette, 'Accent, wallpaper, text size, Lumen\'s picture'],
  accessibility: [Accessibility, 'Contrast, motion, touch targets, screen readers'], security: [Shield, 'Two-step sign-in, passkeys, devices'],
  family: [Users, 'Parent and class links'], earn: [Gift, 'More messages for inviting friends'], voice: [Mic, 'Voices, reading speed, listening language'],
  personas: [Bot, 'Characters Lumen can play'], memory: [Brain, 'What Lumen remembers about you'], prompts: [MessageSquareText, 'Saved prompts and slash commands'],
  notifications: [Bell, 'Push, email and digests'], aikey: [KeyRound, 'Use your own free Gemini key'], developers: [Code2, 'API keys and webhooks'],
};
const GROUPS = [['You', ['profile', 'general', 'chat', 'appearance', 'accessibility', 'voice']], ['Lumen', ['memory', 'personas', 'prompts', 'notifications']], ['Account', ['security', 'data', 'family', 'earn', 'aikey', 'developers']]];

// Phase E: voices per language (mixed Bengali/Hindi/English replies), reading speed, and the
// language the microphone listens in. All speech stays in the browser.
const VOICE_LANGS = [['en', 'English', 'This is how English replies will sound.'], ['bn', 'বাংলা (Bengali)', 'বাংলা উত্তর এইভাবে শোনাবে।'], ['hi', 'हिन्दी (Hindi)', 'हिन्दी जवाब ऐसे सुनाई देंगे।']];
function VoicePanel() {
  const { user, setUser } = useAuth();
  const v = user.settings.voice ?? {};
  const [rate, setRate] = useState(v.rate ?? 1);
  const [listenLang, setListenLang] = useState(v.listenLang ?? '');
  const [voices, setVoices] = useState({ en: '', bn: '', hi: '', ...(v.voices ?? {}) });
  const [installed, setInstalled] = useState({ en: [], bn: [], hi: [] });
  const [status, setStatus] = useState('');
  useEffect(() => {
    const load = () => setInstalled({ en: voicesFor('en'), bn: voicesFor('bn'), hi: voicesFor('hi') });
    load();
    if (!canSpeak()) return undefined;
    window.speechSynthesis.addEventListener('voiceschanged', load);
    return () => window.speechSynthesis.removeEventListener('voiceschanged', load);
  }, []);
  async function save() {
    setStatus('Saving…');
    try {
      const r = await api('/api/me/settings', { method: 'PATCH', body: { voice: { rate, listenLang, voices } } });
      setUser(r.user);
      setStatus('Saved');
    } catch (err) { setStatus(err.message); }
  }
  if (!canSpeak()) return <p className="text-sm text-stone-500">This browser cannot read aloud.</p>;
  return (
    <div className="space-y-4">
      <VoicePrefs />
      <label className="block text-sm"><span className="mb-1 block font-medium">Reading speed: {rate.toFixed(2)}×</span>
        <input type="range" aria-label="Reading speed" min="0.5" max="2" step="0.25" value={rate} onChange={(e) => setRate(Number(e.target.value))} className="w-full accent-lumen-500" />
      </label>
      {VOICE_LANGS.map(([code, name, sample]) => (
        <div key={code} className="text-sm">
          <span className="mb-1 block font-medium">{name} voice</span>
          <div className="flex gap-2">
            <select aria-label={`${name} voice`} className={selectClass} value={voices[code]} onChange={(e) => setVoices((x) => ({ ...x, [code]: e.target.value }))}>
              <option value="">Browser default</option>
              {installed[code].map((x) => <option key={x.name} value={x.name}>{x.name} ({x.lang})</option>)}
            </select>
            <Button variant="outline" aria-label={`Try the ${name} voice`} onClick={() => speak(sample, { lang: `${code}-IN`, rate, voices })}>▶</Button>
          </div>
          {installed[code].length === 0 && <span className="text-xs text-stone-500">No {name} voice is installed on this device; your browser will use its closest one.</span>}
        </div>
      ))}
      <Button variant="outline" onClick={() => { trackEvent('mixed_voice'); speak('Kal amar exam. কাল আমার পরীক্ষা, and मुझे थोड़ा डर लग रहा है।', { lang: 'en-IN', rate, voices }); }}>▶ Try a mixed-language sentence</Button>
      <label className="block text-sm"><span className="mb-1 block font-medium">Microphone listens in</span>
        <select aria-label="Microphone language" className={selectClass} value={listenLang} onChange={(e) => setListenLang(e.target.value)}>
          <option value="">Same as my reply language</option>
          <option value="en-IN">English (India) — also catches Hinglish/Banglish</option>
          <option value="bn-IN">বাংলা</option>
          <option value="hi-IN">हिन्दी</option>
          <option value="en-US">English (US)</option>
        </select>
      </label>
      <div className="flex items-center justify-end gap-3">
        {status && <span role="status" className="text-sm text-ink-2">{status}</span>}
        <Button onClick={save}>Save</Button>
      </div>
    </div>
  );
}

function Toggle({ label, hint, checked, onChange }) {
  return (
    <label className="flex cursor-pointer items-start justify-between gap-6 py-3">
      <span><span className="block text-sm font-medium text-ink">{label}</span>{hint && <span className="mt-0.5 block text-xs leading-relaxed text-ink-3">{hint}</span>}</span>
      <input type="checkbox" aria-label={label} className="mt-0.5" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

const selectClass = 'w-full';

function GeneralPanel({ personas, onSaved }) {
  const { user, setUser } = useAuth();
  const [s, setS] = useState(user.settings);
  const [languages, setLanguages] = useState([]);
  const [sounds, setSounds] = useState(false);
  useEffect(() => { setSounds(soundsOn()); }, []);
  const [status, setStatus] = useState('');
  useEffect(() => { api('/api/ai/options').then((o) => setLanguages(o.languages)).catch(() => {}); }, []);
  const set = (patch) => setS((old) => ({ ...old, ...patch }));

  async function save() {
    setStatus('Saving…');
    try {
      const body = {
        botName: s.botName, theme: s.theme, language: s.language, followUps: s.followUps, uiLanguage: s.uiLanguage ?? 'en',
        memoryEnabled: s.memoryEnabled, defaultPersona: s.defaultPersona || null, voice: { autoRead: s.voice.autoRead },
        streamSpeed: s.streamSpeed ?? 'natural', emojiLevel: s.emojiLevel ?? 'some', lowData: s.lowData ?? 'auto',
        lowQuota: s.lowQuota ?? 'auto', shareAnswers: s.shareAnswers !== false, journeyLog: s.journeyLog !== false,
        ...(!user.guardian && { contentFilter: s.contentFilter ?? 'standard' }),
      };
      const r = await api('/api/me/settings', { method: 'PATCH', body });
      setUser(r.user);
      applyTheme(r.user.settings.theme);
      setStatus('Saved');
      onSaved?.();
    } catch (err) {
      setStatus(err.message);
    }
  }

  return (
    <div className="space-y-4">
      <Field label="Bot name" value={s.botName} maxLength={40} onChange={(e) => set({ botName: e.target.value })} />
      <label className="block text-sm"><span className="mb-1 block font-medium">Theme</span>
        <select className={selectClass} value={s.theme} onChange={(e) => { set({ theme: e.target.value }); applyTheme(e.target.value); }}>
          <option value="system">Same as my device</option><option value="light">Light</option><option value="dark">Dark</option>
        </select>
      </label>
      <label className="block text-sm"><span className="mb-1 block font-medium">Reply language</span>
        <select className={selectClass} value={s.language} onChange={(e) => set({ language: e.target.value })}>
          {languages.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}
        </select>
      </label>
      <label className="block text-sm"><span className="mb-1 block font-medium">How replies appear</span>
        <select className={selectClass} value={s.streamSpeed ?? 'natural'} onChange={(e) => set({ streamSpeed: e.target.value })}>
          <option value="natural">Natural: smooth typing</option><option value="fast">Fast: as fast as they arrive</option><option value="instant">Instant: the whole reply at once</option>
        </select>
      </label>
      <label className="block text-sm"><span className="mb-1 block font-medium">Low-data mode</span>
        <select aria-label="Low-data mode" className={selectClass} value={s.lowData ?? 'auto'} onChange={(e) => set({ lowData: e.target.value })}>
          <option value="auto">Automatic: when my phone saves data or the connection is slow</option>
          <option value="on">Always: short answers, pictures only when tapped</option>
          <option value="off">Off</option>
        </select>
      </label>
      <label className="block text-sm"><span className="mb-1 block font-medium">Content filter{user.guardian ? ' (set by your parent or teacher)' : ''}</span>
        <select aria-label="Content filter" className={selectClass} value={s.contentFilter ?? 'standard'} disabled={Boolean(user.guardian)} onChange={(e) => set({ contentFilter: e.target.value })}>
          <option value="standard">Standard</option><option value="strict">Strict: suitable for a general audience</option><option value="kids">Kids: for children under 13</option>
        </select>
      </label>
      <label className="block text-sm"><span className="mb-1 block font-medium">Low-quota mode</span>
        <select aria-label="Low-quota mode" className={selectClass} value={s.lowQuota ?? 'auto'} onChange={(e) => set({ lowQuota: e.target.value })}>
          <option value="auto">Automatic: short answers when few messages are left</option><option value="on">Always: short answers, saves messages</option><option value="off">Off: full answers</option>
        </select>
      </label>
      <label className="block text-sm"><span className="block font-medium">App language · অ্যাপের ভাষা · ऐप की भाषा</span>
        <span className="block text-xs text-ink-3">The language of buttons and menus. Replies follow the language you write in.</span>
        <select aria-label="App language" value={s.uiLanguage ?? 'en'} onChange={(e) => set({ uiLanguage: e.target.value })} className="mt-1.5 w-full">
          {UI_LANGUAGES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      </label>
      <Toggle label="Share answers to common questions" hint="The same first question (or a question about the same public file) gets one shared answer, without your name. Saves the free quota for everyone." checked={s.shareAnswers !== false} onChange={(v) => set({ shareAnswers: v })} />
      <Toggle label="Help improve Lumen" hint="Share which pages and buttons I use (only their names, never my messages or anything I type). Admins see it as a step list; kept 30 days." checked={s.journeyLog !== false} onChange={(v) => set({ journeyLog: v })} />
      <label className="block text-sm"><span className="mb-1 block font-medium">Emoji in replies</span>
        <select aria-label="Emoji in replies" className={selectClass} value={s.emojiLevel ?? 'some'} onChange={(e) => set({ emojiLevel: e.target.value })}>
          <option value="none">None</option><option value="some">Some (when it fits)</option><option value="lots">Lots 🎉</option>
        </select>
      </label>
      <label className="block text-sm"><span className="mb-1 block font-medium">Default persona for new chats</span>
        <select className={selectClass} value={s.defaultPersona ?? ''} onChange={(e) => set({ defaultPersona: e.target.value || null })}>
          <option value="">None ({s.botName || 'Lumen'} as itself)</option>
          {personas.map((p) => <option key={p.id} value={p.id}>{p.emoji} {p.name}</option>)}
        </select>
      </label>
      <div className="divide-y divide-line rounded-xl border border-line px-4">
        <Toggle label="Follow-up suggestions" hint="Show question chips under each reply" checked={s.followUps} onChange={(v) => set({ followUps: v })} />
        <Toggle label="Memory" hint="Let Lumen remember facts you tell it, across chats" checked={s.memoryEnabled} onChange={(v) => set({ memoryEnabled: v })} />
        <Toggle label="Read replies aloud" hint="Speak each new reply with your browser's voice" checked={s.voice.autoRead} onChange={(v) => set({ voice: { ...s.voice, autoRead: v } })} />
        <Toggle label="Soft sounds" hint="A quiet tick when you send and a chime when a reply is ready. Kept on this device, no need to press Save." checked={sounds} onChange={(v) => { setSoundsOn(v); setSounds(v); if (v) playSound('reply'); }} />
      </div>
      <div className="flex items-center justify-end gap-3">
        {status && <span role="status" className="text-sm text-ink-2">{status}</span>}
        <Button onClick={save}>Save</Button>
      </div>
    </div>
  );
}

export default function SettingsDialog({ open, onClose, personas, onPersonasChanged, initialTab = 'general' }) {
  const [tab, setTab] = useState(initialTab);
  const { t: tt } = useT();
  useEffect(() => { if (open) setTab(initialTab); }, [open, initialTab]);
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  const [Icon, blurb] = TAB_META[tab] ?? [Settings2, ''];
  const label = TABS.find(([id]) => id === tab)?.[1];
  const tabButton = (id, lbl, rail) => {
    const [I] = TAB_META[id];
    return (
      <button key={id} role="tab" aria-selected={tab === id} type="button" onClick={() => setTab(id)} aria-label={lbl}
        className={cn('flex shrink-0 items-center gap-2.5 text-sm transition duration-fast',
          rail ? 'w-full rounded-lg px-2.5 py-1.5 text-left' : 'h-10 border-b-2 px-3',
          rail ? (tab === id ? 'bg-surface-3 font-medium text-ink shadow-xs' : 'text-ink-2 hover:bg-surface-3/60 hover:text-ink')
            : (tab === id ? 'border-lumen-500 font-medium text-ink' : 'border-transparent text-ink-3 hover:text-ink'))}>
        {rail && <I aria-hidden className={cn('h-4 w-4', tab === id ? 'text-lumen-600 dark:text-lumen-400' : 'text-ink-3')} />}{tt(`settings.${id}`)}
      </button>
    );
  };
  return (
    <div className="fixed inset-0 z-50 grid animate-fade-in place-items-center bg-stone-950/40 backdrop-blur-[2px] sm:p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Settings" onClick={(e) => e.stopPropagation()}
        className="flex h-[100dvh] w-full max-w-4xl animate-fade-up flex-col overflow-hidden bg-surface-2 shadow-lg sm:h-[min(44rem,88dvh)] sm:rounded-2xl sm:border sm:border-line md:flex-row">
        {/* Rail (desktop). */}
        <nav aria-label="Settings sections" className="hidden w-60 shrink-0 flex-col border-r border-line bg-surface-1 p-3 md:flex">
          <h2 className="px-2.5 pb-3 pt-1 text-lg font-semibold tracking-tight">Settings</h2>
          <div role="tablist" aria-orientation="vertical" className="flex-1 space-y-4 overflow-y-auto">
            {GROUPS.map(([g, ids]) => (
              <div key={g}>
                <p className="px-2.5 pb-1 text-2xs font-medium uppercase tracking-wider text-ink-3">{g}</p>
                <div className="space-y-0.5">{ids.map((id) => tabButton(id, TABS.find(([t]) => t === id)[1], true))}</div>
              </div>
            ))}
          </div>
        </nav>
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div className="flex items-center gap-3 border-b border-line px-4 py-3 md:px-6 md:py-4">
            <span className="hidden h-9 w-9 place-items-center rounded-lg bg-lumen-500/10 text-lumen-700 dark:text-lumen-400 md:grid"><Icon aria-hidden className="h-[18px] w-[18px]" /></span>
            <div className="min-w-0">
              <h2 className="font-semibold md:hidden">Settings</h2>
              <p className="hidden font-semibold md:block">{tt(`settings.${tab}`) || label}</p>
              <p className="hidden truncate text-xs text-ink-3 md:block">{blurb}</p>
            </div>
            <button type="button" onClick={onClose} aria-label="Close settings" className="ml-auto grid h-9 w-9 place-items-center rounded-lg text-ink-3 transition hover:bg-surface-1 hover:text-ink"><X aria-hidden className="h-5 w-5" /></button>
          </div>
          {/* Tabs (phones and small tablets). */}
          <div role="tablist" className="scrollbar-none flex shrink-0 overflow-x-auto border-b border-line px-2 md:hidden">
            {TABS.map(([id, lbl]) => tabButton(id, lbl, false))}
          </div>
          <div key={tab} className="settings-body min-h-0 flex-1 animate-fade-in overflow-y-auto overscroll-contain p-4 pb-[max(1rem,env(safe-area-inset-bottom))] md:p-6">
            {tab === 'profile' && <ProfilePanel />}
            {tab === 'data' && <DataPanel />}
            {tab === 'chat' && <ChatPrefsPanel />}
            {tab === 'general' && <GeneralPanel personas={personas} />}
            {tab === 'voice' && <VoicePanel />}
            {tab === 'earn' && <CreditsPanel />}
            {tab === 'security' && <SecurityPanel />}
            {tab === 'appearance' && <AppearancePanel />}
            {tab === 'accessibility' && <AccessibilityPanel />}
            {tab === 'family' && <FamilyPanel />}
            {tab === 'personas' && <PersonasPanel personas={personas} onChanged={onPersonasChanged} />}
            {tab === 'memory' && <MemoryPanel />}
            {tab === 'notifications' && <NotificationsPanel />}
            {tab === 'aikey' && <AiKeyPanel />}
            {tab === 'prompts' && <PromptsPanel />}
            {tab === 'developers' && <DevelopersPanel />}
          </div>
        </div>
      </div>
    </div>
  );
}
