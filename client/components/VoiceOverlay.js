'use client';
// Full-screen voice mode for hands-free conversations: one big orb that shows what Lumen is doing.
// While listening, the orb follows the microphone's loudness, but only when the browser has already
// granted the microphone (hands-free asked for it); it never prompts by itself. The stream is
// stopped when listening ends or the overlay closes.
import { useEffect, useState } from 'react';
import { Minimize2, Square } from 'lucide-react';
import Orb from './Orb';

function useMicLevel(active) {
  const [level, setLevel] = useState(0);
  useEffect(() => {
    if (!active) { setLevel(0); return undefined; }
    let stream; let ctx; let raf; let stop = false;
    (async () => {
      try {
        const perm = await navigator.permissions?.query({ name: 'microphone' });
        if (perm?.state !== 'granted' || stop) return;
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (stop) { stream.getTracks().forEach((t) => t.stop()); return; }
        ctx = new AudioContext();
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        ctx.createMediaStreamSource(stream).connect(analyser);
        const data = new Uint8Array(analyser.frequencyBinCount);
        const tick = () => {
          analyser.getByteFrequencyData(data);
          const avg = data.reduce((a, b) => a + b, 0) / data.length / 255;
          setLevel((old) => old * 0.7 + Math.min(1, avg * 3) * 0.3);
          raf = requestAnimationFrame(tick);
        };
        tick();
      } catch { /* no level: the orb keeps its listening ripples */ }
    })();
    return () => { stop = true; cancelAnimationFrame(raf); stream?.getTracks().forEach((t) => t.stop()); ctx?.close().catch(() => {}); };
  }, [active]);
  return level;
}

export default function VoiceOverlay({ state, botName, onStop, onMinimise }) {
  const level = useMicLevel(state === 'listening');
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onMinimise(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onMinimise]);
  const words = { listening: 'Listening… speak now', thinking: `${botName} is thinking…`, speaking: `${botName} is speaking` }[state];
  return (
    <div role="dialog" aria-modal="true" aria-label="Voice mode" className="fixed inset-0 z-[65] flex animate-fade-in flex-col items-center justify-between bg-bg/95 px-6 pb-[max(2rem,env(safe-area-inset-bottom))] pt-6 backdrop-blur-glass">
      <div className="flex w-full max-w-3xl justify-end">
        <button type="button" onClick={onMinimise} aria-label="Leave full screen" className="grid h-10 w-10 place-items-center rounded-full text-ink-3 transition hover:bg-surface-2 hover:text-ink"><Minimize2 aria-hidden className="h-5 w-5" /></button>
      </div>
      <div className="flex flex-col items-center">
        <Orb state={state === 'listening' && level > 0.02 ? 'speaking' : state} level={level} size={Math.min(240, typeof window !== 'undefined' ? window.innerWidth * 0.55 : 200)} label={words} />
        <p aria-live="polite" className="mt-10 text-xl font-medium tracking-tight text-ink">{words}</p>
        <p className="mt-2 text-sm text-ink-3">It listens again after each reply. Stay quiet for a while to stop.</p>
      </div>
      <button type="button" onClick={onStop} className="flex h-14 items-center gap-2 rounded-full bg-danger px-8 text-base font-semibold text-white shadow-md transition active:scale-[0.98] dark:text-stone-950">
        <Square aria-hidden className="h-4 w-4 fill-current" />End conversation
      </button>
    </div>
  );
}
