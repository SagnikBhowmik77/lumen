'use client';
import { IndicFontPrefs } from './PreferencePanels';
// Phase M: Settings → Appearance (accent, wallpaper, seasonal theme, text size, readable font, bot
// avatar, greeting) and Settings → Accessibility (high contrast, reduced motion, large touch
// targets, what screen readers hear as replies stream). Plus the bot avatar and the season banner.
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useSite } from '@/lib/site';
import { imageUrl, isImageFile, uploadImage } from '@/lib/images';
import { ACCENTS, SEASONS, WALLPAPERS, seasonFor, seasonOn } from '@/lib/appearance';

const select = 'w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm dark:border-stone-700 dark:bg-stone-900';
const AVATAR_EMOJI = ['🦉', '🤖', '🐯', '🪷', '🌟', '🐘', '🦚', '🧠', '📚', '☕'];

// Signed addresses of my avatar / wallpaper images, shared by every message on the page.
let mediaLoad = null;
const listeners = new Set();
export function refreshMedia() {
  mediaLoad = api('/api/me/media').catch(() => ({}));
  mediaLoad.then((m) => listeners.forEach((fn) => fn(m)));
  return mediaLoad;
}
export function useMedia() {
  const [m, setM] = useState({});
  useEffect(() => {
    listeners.add(setM);
    (mediaLoad ?? refreshMedia()).then(setM);
    return () => listeners.delete(setM);
  }, []);
  return m;
}

export function BotAvatar({ settings, botName, size = 'h-7 w-7' }) {
  const media = useMedia();
  const a = settings?.botAvatar ?? {};
  const base = `grid ${size} shrink-0 place-items-center overflow-hidden rounded-lg`;
  if (a.kind === 'image' && media.avatarUrl) return <img src={imageUrl(media.avatarUrl)} alt="" aria-hidden className={`${base} object-cover`} />;
  if (a.kind === 'emoji' && a.emoji) return <span aria-hidden className={`${base} bg-lumen-100 text-base dark:bg-lumen-700/30`}>{a.emoji}</span>;
  return <span aria-hidden className={`${base} !rounded-full text-xs font-semibold text-white shadow-[inset_0_-2px_4px_rgb(var(--lumen-800)/0.35)]`} style={{ background: 'radial-gradient(circle at 36% 30%, rgb(var(--lumen-200)), rgb(var(--lumen-500)) 55%, rgb(var(--lumen-700)))' }}>{(botName || 'L')[0]}</span>;
}

export function SeasonBanner({ settings }) {
  const { feature } = useSite();
  const key = feature('seasonal_themes') ? seasonFor(settings?.appearance?.seasonal ?? 'auto') : null;
  if (!key) return null;
  const s = SEASONS[key];
  return <span aria-label={`${s.name} theme`} className="shrink-0 rounded-full bg-lumen-100 px-2 py-0.5 text-xs text-lumen-800 dark:bg-lumen-700/30 dark:text-lumen-200">{s.emoji} {s.greeting}</span>;
}

// Saves one part of the settings at once and applies it.
export function useSave() {
  const { user, setUser } = useAuth();
  const [state, setState] = useState('');
  // Shown at once (the look changes as you click), put back if saving fails.
  async function save(body) {
    const before = user;
    setUser((u) => {
      const settings = { ...u.settings };
      for (const [k, v] of Object.entries(body)) settings[k] = v && typeof v === 'object' && !Array.isArray(v) ? { ...(settings[k] ?? {}), ...v } : v;
      return { ...u, settings };
    });
    setState('saving');
    try { const r = await api('/api/me/settings', { method: 'PATCH', body }); setUser(r.user); setState('saved'); return r.user; } catch (err) { setUser(before); setState(err.message); return null; }
  }
  return { save, state };
}

export function AppearancePanel() {
  const { user } = useAuth();
  const { feature } = useSite();
  const { save, state } = useSave();
  const s = user.settings ?? {};
  const a = s.appearance ?? {};
  const av = s.botAvatar ?? { kind: 'letter' };
  const [greeting, setGreeting] = useState(s.greeting ?? '');
  async function uploadFor(which, file) {
    if (!file || !isImageFile(file)) return;
    const up = await uploadImage(file);
    if (which === 'avatar') await save({ botAvatar: { kind: 'image', upload: up.id } });
    else await save({ appearance: { wallpaper: 'custom', wallpaperUpload: up.id } });
    await refreshMedia();
  }
  const today = seasonOn();
  return (
    <div className="space-y-5 text-sm">
      <section>
        <p className="mb-1 font-medium">Accent colour</p>
        <div role="radiogroup" aria-label="Accent colour" className="flex gap-2">{ACCENTS.map(([k, hex]) => (
          <button key={k} type="button" role="radio" aria-checked={(a.accent ?? 'amber') === k} aria-label={k} onClick={() => save({ appearance: { accent: k } })}
            className={`h-8 w-8 rounded-full ring-offset-2 ${(a.accent ?? 'amber') === k ? 'ring-2 ring-stone-900 dark:ring-white' : ''}`} style={{ background: hex }} />
        ))}</div>
      </section>
      <section>
        <p className="mb-1 font-medium">Chat wallpaper</p>
        <div role="radiogroup" aria-label="Chat wallpaper" className="grid grid-cols-4 gap-2">{WALLPAPERS.map(([k, label]) => (
          <button key={k} type="button" role="radio" aria-checked={(a.wallpaper ?? 'none') === k}
            onClick={() => (k === 'custom' ? document.getElementById('wallpaper-file')?.click() : save({ appearance: { wallpaper: k } }))}
            className={`wallpaper-${k} h-14 rounded-lg border text-xs ${(a.wallpaper ?? 'none') === k ? 'border-lumen-500 ring-2 ring-lumen-400' : 'border-stone-300 dark:border-stone-700'}`}>{label}</button>
        ))}</div>
        <input id="wallpaper-file" aria-label="Wallpaper photo" type="file" accept="image/*" className="hidden" onChange={(e) => uploadFor('wallpaper', e.target.files?.[0])} />
      </section>
      {feature('seasonal_themes') && (
        <label className="block"><span className="mb-1 block font-medium">Festival themes</span>
          <select aria-label="Festival themes" className={select} value={a.seasonal ?? 'auto'} onChange={(e) => save({ appearance: { seasonal: e.target.value } })}>
            <option value="auto">Automatic{today ? ` (now: ${SEASONS[today].name})` : ' (on festival days)'}</option>
            <option value="off">Off</option>
            {Object.entries(SEASONS).map(([k, v]) => <option key={k} value={k}>{v.emoji} {v.name}</option>)}
          </select>
        </label>
      )}
      <label className="block"><span className="mb-1 block font-medium">Text size</span>
        <select aria-label="Text size" className={select} value={a.fontSize ?? 'md'} onChange={(e) => save({ appearance: { fontSize: e.target.value } })}>
          <option value="sm">Small</option><option value="md">Normal</option><option value="lg">Large</option><option value="xl">Extra large</option>
        </select>
      </label>
      <IndicFontPrefs />
      <label className="flex items-center justify-between gap-3"><span><span className="block font-medium">Easy-reading font</span><span className="text-xs text-stone-500">Lexend, with wider letter and word spacing (helps many people with dyslexia)</span></span>
        <input type="checkbox" aria-label="Easy-reading font" className="accent-lumen-500" checked={Boolean(a.dyslexiaFont)} onChange={(e) => save({ appearance: { dyslexiaFont: e.target.checked } })} />
      </label>
      <section>
        <p className="mb-1 font-medium">{s.botName || 'Lumen'}&apos;s picture</p>
        <div role="radiogroup" aria-label="Bot picture" className="flex flex-wrap items-center gap-1">
          <button type="button" role="radio" aria-checked={av.kind === 'letter'} aria-label="First letter" onClick={() => save({ botAvatar: { kind: 'letter' } })}
            className={`rounded-lg p-0.5 ${av.kind === 'letter' ? 'ring-2 ring-lumen-400' : ''}`}><BotAvatar settings={{ botAvatar: { kind: 'letter' } }} botName={s.botName} size="h-9 w-9" /></button>
          {AVATAR_EMOJI.map((e) => (
            <button key={e} type="button" role="radio" aria-checked={av.kind === 'emoji' && av.emoji === e} aria-label={e} onClick={() => save({ botAvatar: { kind: 'emoji', emoji: e } })}
              className={`grid h-10 w-10 place-items-center rounded-lg text-xl ${av.kind === 'emoji' && av.emoji === e ? 'bg-lumen-100 ring-2 ring-lumen-400 dark:bg-lumen-700/30' : 'hover:bg-stone-100 dark:hover:bg-stone-800'}`}>{e}</button>
          ))}
          <label className={`cursor-pointer rounded-lg border px-2 py-2 text-xs ${av.kind === 'image' ? 'border-lumen-500' : 'border-stone-300 dark:border-stone-700'}`}>📷 My photo
            <input aria-label="Bot photo" type="file" accept="image/*" className="hidden" onChange={(e) => uploadFor('avatar', e.target.files?.[0])} /></label>
        </div>
      </section>
      <label className="block"><span className="mb-1 block font-medium">Greeting on a new chat</span>
        <div className="flex gap-2">
          <input aria-label="Greeting" maxLength={120} value={greeting} placeholder={`Hi ${user.name.split(' ')[0]}, what can I help with?`} onChange={(e) => setGreeting(e.target.value)} className={select} />
          <button type="button" className="rounded-lg bg-lumen-500 px-3 text-sm font-medium text-stone-950" onClick={() => save({ greeting: greeting.trim() })}>Save</button>
        </div>
      </label>
      {state && <p role="status" className="text-xs text-stone-500">{state === 'saving' ? 'Saving…' : state === 'saved' ? 'Saved' : state}</p>}
    </div>
  );
}

export function AccessibilityPanel() {
  const { user } = useAuth();
  const { save, state } = useSave();
  const x = user.settings?.accessibility ?? {};
  const toggle = (key, label, hint) => (
    <label className="flex items-center justify-between gap-3">
      <span><span className="block font-medium">{label}</span><span className="text-xs text-stone-500">{hint}</span></span>
      <input type="checkbox" aria-label={label} className="accent-lumen-500" checked={Boolean(x[key])} onChange={(e) => save({ accessibility: { [key]: e.target.checked } })} />
    </label>
  );
  return (
    <div className="space-y-4 text-sm">
      {toggle('highContrast', 'High contrast', 'Stronger text and borders, underlined links, a bold focus outline')}
      <label className="block"><span className="mb-1 block font-medium">Reduce motion</span>
        <select aria-label="Reduce motion" className={select} value={x.reducedMotion ?? 'system'} onChange={(e) => save({ accessibility: { reducedMotion: e.target.value } })}>
          <option value="system">Same as my device</option><option value="on">On: no animations, replies appear without typing effect</option><option value="off">Off</option>
        </select>
      </label>
      {toggle('largeTouch', 'Large touch targets', 'Bigger buttons and controls, easier to tap')}
      <label className="block"><span className="mb-1 block font-medium">Screen reader announcements</span>
        <select aria-label="Screen reader announcements" className={select} value={x.announce ?? 'summary'} onChange={(e) => save({ accessibility: { announce: e.target.value } })}>
          <option value="summary">Say when a reply starts and its first lines when it ends</option>
          <option value="full">Read out the whole reply when it ends</option>
          <option value="off">Off</option>
        </select>
      </label>
      {state && <p role="status" className="text-xs text-stone-500">{state === 'saving' ? 'Saving…' : state === 'saved' ? 'Saved' : state}</p>}
    </div>
  );
}
