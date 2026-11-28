'use client';
import { numLocale } from '@/lib/format';
import { useEffect, useRef, useState } from 'react';
import { ArrowUp, Globe, ImagePlus, Loader2, Mic, PenLine, Sparkles, Square, X } from 'lucide-react';
import { Button, IconButton, cn } from './ui';
import { useT } from '@/lib/i18n';
import { api, trackEvent } from '@/lib/api';
import { canListen, listen } from '@/lib/voice';
import { useSite } from '@/lib/site';
import { useAuth } from '@/lib/auth';
import { Attachments } from './MessageTools';
import { imageUrl, isImageFile, uploadImage } from '@/lib/images';
import dynamic from 'next/dynamic';

// Phase S: loaded only when someone opens it.
const SketchPad = dynamic(() => import('./SketchPad'), { ssr: false });

// Pasting more than this becomes an attachment instead of flooding the box.
const PASTE_LIMIT = 2000;
const ATTACH_MAX = 60_000;

// The message box: Enter sends, Shift+Enter adds a line, "/" opens saved prompts, ✨ improves the
// question, long pastes become attachments; Stop while Lumen is answering.
export default function Composer({
  onSend, onStop, replying, disabled, draft, setDraft, attachments = [], setAttachments, lang, placeholder = 'Message Lumen…',
  images = [], setImages, webSearch = false, setWebSearch,
}) {
  const { t } = useT();
  const { user } = useAuth();
  const ctrlToSend = user?.settings?.chat?.sendKey === 'ctrl-enter';
  const holdToTalk = user?.settings?.voice?.inputMode === 'hold';
  const sendAfterSpeech = user?.settings?.voice?.afterSpeech === 'send';
  const ref = useRef(null);
  const picker = useRef(null);
  const stopListening = useRef(null);
  const [listening, setListening] = useState(false);
  const { feature } = useSite();
  const [micError, setMicError] = useState('');
  const [notice, setNotice] = useState('');
  const [hasMic, setHasMic] = useState(false);
  const [prompts, setPrompts] = useState(null);
  const [pick, setPick] = useState(0);
  const [improved, setImproved] = useState(null);
  const [improving, setImproving] = useState(false);
  useEffect(() => { setHasMic(canListen()); }, []);
  const text = draft;
  const setText = setDraft;

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 240)}px`;
  }, [text]);

  // Slash commands: "/em" lists /email …; the list loads the first time "/" is typed.
  const slash = /^\/([\w-]*)$/.exec(text);
  const slashOn = Boolean(slash);
  useEffect(() => {
    if (slashOn && prompts === null) {
      setPrompts([]);
      api('/api/prompts').then((r) => setPrompts([...r.mine.map((p) => ({ ...p, mine: true })), ...r.builtIns])).catch(() => {});
    }
  }, [slashOn, prompts]);
  const matches = slash && prompts ? prompts.filter((p) => p.command.startsWith(slash[1].toLowerCase())).slice(0, 8) : [];
  useEffect(() => { setPick(0); }, [text]);
  const usePrompt = (p) => {
    // Saved prompts are trimmed; leave room to keep typing after "…notes on:".
    const value = /\s$/.test(p.text) ? p.text : `${p.text} `;
    setText(value);
    requestAnimationFrame(() => { const el = ref.current; if (el) { el.focus(); el.setSelectionRange(value.length, value.length); } });
  };

  const uploading = images.some((i) => i.uploading);
  const ready = images.filter((i) => i.id);
  const send = (override) => {
    const value = (typeof override === 'string' ? override : text).trim();
    if ((!value && !attachments.length && !ready.length) || replying || disabled || uploading) return;
    onSend(value || (ready.length ? 'What is in this image?' : 'Please read the attached text.'), attachments, { imageIds: ready.map((i) => i.id), webSearch });
    setText('');
    setImproved(null);
    setNotice('');
  };

  const [sketching, setSketching] = useState(false);
  // Images: picked, pasted or dropped; shrunk and uploaded straight away, sent with the message.
  async function addImages(files) {
    if (!setImages) return;
    const list = [...files].filter(isImageFile);
    if (!list.length) return;
    const room = 4 - images.length;
    if (room <= 0) { setNotice('At most 4 images per message.'); return; }
    for (const file of list.slice(0, room)) {
      const key = `${file.name}-${Math.random().toString(36).slice(2)}`;
      setImages((cur) => [...cur, { key, name: file.name, uploading: true, preview: URL.createObjectURL(file) }]);
      try {
        const up = await uploadImage(file);
        setImages((cur) => cur.map((i) => (i.key === key ? { ...i, ...up, uploading: false } : i)));
      } catch (err) {
        setImages((cur) => cur.filter((i) => i.key !== key));
        setNotice(err.message);
      }
    }
    if (list.length > room) setNotice('At most 4 images per message.');
  }

  function onPaste(e) {
    const files = [...(e.clipboardData.files ?? [])].filter(isImageFile);
    if (files.length && setImages && feature('images')) { e.preventDefault(); addImages(files); return; }
    const pasted = e.clipboardData.getData('text');
    if (pasted.length <= PASTE_LIMIT || !setAttachments) return;
    e.preventDefault();
    if (attachments.length >= 3) { setNotice('At most 3 attachments per message.'); return; }
    const used = attachments.reduce((n, a) => n + a.text.length, 0);
    const room = ATTACH_MAX - used;
    if (room <= 0) { setNotice('Attachments are full (60,000 characters per message).'); return; }
    setAttachments([...attachments, { name: `Pasted text ${attachments.length + 1}`, text: pasted.slice(0, room) }]);
    setNotice(pasted.length > room ? `Long paste attached (cut to ${room.toLocaleString(numLocale())} characters).` : 'Long paste added as an attachment.');
  }

  async function improve() {
    setImproving(true);
    setNotice('');
    try {
      const r = await api('/api/ai/improve', { method: 'POST', body: { text: text.trim() } });
      setImproved(r.improved);
    } catch (err) { setNotice(err.message); } finally { setImproving(false); }
  }

  // Speak instead of typing: the words appear in the box. Settings decide whether they are sent at
  // once or left to check, and whether the mic is tapped on/off or held while talking.
  const heardRef = useRef('');
  const startMic = () => {
    if (listening) return;
    setMicError('');
    trackEvent('voice_input');
    const before = text ? `${text} ` : '';
    heardRef.current = '';
    setListening(true);
    stopListening.current = listen({
      lang,
      onText: (heard) => { heardRef.current = before + heard; setText(before + heard); },
      onEnd: () => {
        setListening(false);
        if (sendAfterSpeech && heardRef.current.trim()) send(heardRef.current);
      },
      onError: (code) => setMicError(code === 'not-allowed' ? 'Microphone access was blocked. Allow it in the browser to talk to Lumen.' : 'Could not hear that. Try again.'),
    });
  };
  const stopMic = () => stopListening.current?.();
  const toggleMic = () => (listening ? stopMic() : startMic());
  // Hold to talk: press and hold the mic (mouse, touch or the Space key on the button).
  const holdProps = holdToTalk ? {
    onPointerDown: (e) => { e.preventDefault(); startMic(); },
    onPointerUp: stopMic,
    onPointerLeave: () => { if (listening) stopMic(); },
    onKeyDown: (e) => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); startMic(); } },
    onKeyUp: (e) => { if (e.key === ' ' || e.key === 'Enter') stopMic(); },
    onClick: (e) => e.preventDefault(),
  } : { onClick: toggleMic };

  const canSend = (text.trim() || attachments.length || ready.length) && !disabled && !uploading;
  // On phones, keep the box in view above the on-screen keyboard.
  const keepInView = () => {
    if (!window.matchMedia('(pointer: coarse)').matches) return;
    setTimeout(() => ref.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 300);
  };
  return (
    <div className="composer px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2 sm:px-4">
      <div className="relative mx-auto max-w-3xl">
        {matches.length > 0 && (
          <ul role="listbox" aria-label="Saved prompts" data-private className="absolute bottom-full left-0 z-20 mb-2 w-full max-w-md animate-fade-up overflow-hidden rounded-xl border border-line bg-surface-3 p-1 text-sm shadow-lg">
            {matches.map((p, i) => (
              <li key={`${p.mine ? 'm' : 'b'}-${p.command}`} role="option" aria-selected={i === pick}>
                <button type="button" onMouseDown={(e) => { e.preventDefault(); usePrompt(p); }}
                  className={cn('flex w-full items-baseline gap-2 rounded-lg px-2.5 py-1.5 text-left', i === pick && 'bg-ink/[0.06]')}>
                  <span className="font-mono text-lumen-700 dark:text-lumen-300">/{p.command}</span>
                  <span className="truncate text-ink-2">{p.title}{p.mine ? ' · mine' : ''}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {improved && (
          <div className="mb-2 animate-fade-up rounded-xl border border-lumen-500/30 bg-lumen-500/[0.07] p-3 text-sm">
            <div className="mb-1 flex items-center gap-1.5 text-xs font-medium text-lumen-700 dark:text-lumen-300"><Sparkles aria-hidden className="h-3.5 w-3.5" />A clearer way to ask</div>
            <p className="whitespace-pre-wrap text-ink">{improved}</p>
            <div className="mt-2 flex gap-2">
              <Button size="xs" onClick={() => { setText(improved); setImproved(null); ref.current?.focus(); }}>Use this</Button>
              <Button size="xs" variant="ghost" onClick={() => setImproved(null)}>Keep mine</Button>
            </div>
          </div>
        )}
        <div className="rounded-2xl border border-line-strong bg-surface-2 shadow-sm transition duration-base focus-within:border-lumen-500/60 focus-within:shadow-ring dark:bg-surface-3">
          {(images.length > 0 || attachments.length > 0) && (
            <div className="flex flex-wrap items-start gap-2 px-3 pt-3">
              {images.length > 0 && (
                <div className="flex flex-wrap gap-2" aria-label="Images to send">
                  {images.map((i) => (
                    <span key={i.key} className="relative">
                      <img src={i.preview ?? imageUrl(i.url)} alt={i.name} className={cn('h-16 w-16 rounded-lg border border-line object-cover', i.uploading && 'opacity-50')} />
                      {i.uploading && <span className="absolute inset-0 grid place-items-center"><Loader2 aria-label="Uploading" className="h-4 w-4 animate-spin text-ink" /></span>}
                      <button type="button" aria-label={`Remove image ${i.name}`} onClick={() => setImages((cur) => cur.filter((x) => x.key !== i.key))}
                        className="absolute -right-1.5 -top-1.5 grid h-5 w-5 place-items-center rounded-full bg-stone-900 text-white shadow-sm dark:bg-stone-100 dark:text-stone-900"><X className="h-3 w-3" /></button>
                    </span>
                  ))}
                </div>
              )}
              {attachments.length > 0 && (
                <div className="flex" data-private>
                  <Attachments items={attachments} onRemove={(i) => setAttachments(attachments.filter((_, j) => j !== i))} />
                </div>
              )}
            </div>
          )}
          <textarea
            id="composer-input"
            ref={ref}
            rows={1}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onPaste={onPaste}
            onFocus={keepInView}
            enterKeyHint={ctrlToSend ? 'enter' : 'send'}
            onKeyDown={(e) => {
              if (matches.length) {
                if (e.key === 'ArrowDown') { e.preventDefault(); setPick((p) => (p + 1) % matches.length); return; }
                if (e.key === 'ArrowUp') { e.preventDefault(); setPick((p) => (p - 1 + matches.length) % matches.length); return; }
                if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); usePrompt(matches[pick]); return; }
                if (e.key === 'Escape') { e.preventDefault(); setText(''); return; }
              }
              // Settings: Enter sends (Shift+Enter = new line), or Ctrl/Cmd+Enter sends (Enter = new line).
              if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
              if (ctrlToSend ? (e.ctrlKey || e.metaKey) : !e.shiftKey) { e.preventDefault(); send(); }
            }}
            placeholder={placeholder}
            aria-label="Message"
            maxLength={8000}
            className="block max-h-60 min-h-[3rem] w-full resize-none bg-transparent px-4 pb-1 pt-3.5 text-[0.95rem] leading-relaxed text-ink outline-none placeholder:text-ink-3 sm:text-base"
          />
          <div className="flex items-center gap-0.5 px-2 pb-2">
            {setImages && feature('images') && !replying && (
              <>
                <input ref={picker} type="file" accept="image/png,image/jpeg,image/webp,image/gif" multiple className="hidden" aria-label="Choose images"
                  onChange={(e) => { addImages(e.target.files ?? []); e.target.value = ''; }} />
                <IconButton label="Add images" onClick={() => picker.current?.click()}><ImagePlus className="h-[18px] w-[18px]" /></IconButton>
                {feature('sketch_pad') && <IconButton label="Draw a sketch" onClick={() => setSketching(true)}><PenLine className="h-[18px] w-[18px]" /></IconButton>}
                {sketching && <SketchPad onAdd={(file) => addImages([file])} onClose={() => setSketching(false)} />}
              </>
            )}
            {setWebSearch && feature('web_search') && !replying && (
              <Tool label="Search the web" pressed={webSearch} onClick={() => setWebSearch(!webSearch)}
                title={webSearch ? 'Web search is on for this message' : 'Search the web for this message'}>
                <Globe className="h-[18px] w-[18px]" />{webSearch && <span className="text-xs font-medium">Web</span>}
              </Tool>
            )}
            {feature('prompt_coach') && !replying && text.trim().length >= 8 && !slash && (
              <IconButton label="Improve my question" onClick={improve} disabled={improving} className="animate-fade-in">
                {improving ? <Loader2 className="h-[18px] w-[18px] animate-spin" /> : <Sparkles className="h-[18px] w-[18px]" />}
              </IconButton>
            )}
            <span className="flex-1" />
            {hasMic && feature('voice') && !replying && (
              <Tool label={holdToTalk ? (listening ? 'Listening, let go to stop' : 'Hold to talk') : listening ? 'Stop listening' : 'Speak your message'} pressed={listening} danger={listening} {...holdProps}>
                <Mic className={cn('h-[18px] w-[18px]', listening && 'animate-pulse')} />
              </Tool>
            )}
            {replying ? (
              <Button variant="secondary" onClick={onStop} aria-label="Stop the reply" className="h-10 w-10 rounded-full px-0">
                <Square aria-hidden className="h-3.5 w-3.5 fill-current" />
              </Button>
            ) : (
              <Button onClick={send} disabled={!canSend} aria-label="Send" title={t('composer.send')}
                className={cn('magnetic h-10 w-10 rounded-full px-0 shadow-sm', !canSend && '!bg-ink/10 !text-ink-3 !opacity-100 shadow-none')}>
                <ArrowUp aria-hidden className="h-[18px] w-[18px]" strokeWidth={2.4} />
              </Button>
            )}
          </div>
        </div>
      </div>
      {(micError || notice) && <p role="status" className="mx-auto mt-1.5 max-w-3xl px-2 text-xs text-ink-2">{micError || notice}</p>}
      <p className="mx-auto mt-2 hidden max-w-3xl px-2 text-center text-2xs text-ink-3 sm:block">Lumen can make mistakes. Check important facts. Type / for saved prompts · press ? for shortcuts</p>
    </div>
  );
}

// A toggle in the composer's tool row (pressed state shown with the accent).
function Tool({ label, pressed, danger, children, className = '', ...props }) {
  return (
    <Button variant="ghost" size="sm" aria-label={label} aria-pressed={pressed} {...props}
      className={cn('h-9 min-w-9 gap-1 px-2', pressed && (danger ? 'bg-danger/10 text-danger' : 'bg-lumen-500/10 text-lumen-700 dark:text-lumen-300'), className)}>
      {children}
    </Button>
  );
}
