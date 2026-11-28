'use client';
// Small moments of delight, all optional and all off for calm motion:
// - confetti(): a short burst of saffron / marigold paper (DOM only, no library, ~1.6 s).
// - playSound(kind): soft UI sounds made with Web Audio (no audio files are downloaded).
//   Off unless the person switches "Soft sounds" on (localStorage 'lumen.sounds' = 'on').

const calm = () => {
  const h = document.documentElement.classList;
  return matchMedia('(prefers-reduced-motion: reduce)').matches || h.contains('reduce-motion') || h.contains('low-data');
};

const COLORS = ['#F59E0B', '#E8890C', '#FBBF24', '#C2410C', '#FDE68A', '#16A34A'];

export function confetti({ x = 0.5, y = 0.35, count = 46 } = {}) {
  if (typeof window === 'undefined' || calm()) return;
  const layer = document.createElement('div');
  layer.setAttribute('aria-hidden', 'true');
  layer.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:90;overflow:hidden';
  document.body.appendChild(layer);
  const ox = window.innerWidth * x; const oy = window.innerHeight * y;
  for (let i = 0; i < count; i++) {
    const p = document.createElement('span');
    const w = 5 + Math.random() * 5; const round = Math.random() < 0.35;
    p.style.cssText = `position:absolute;left:${ox}px;top:${oy}px;width:${w}px;height:${round ? w : w * 1.6}px;border-radius:${round ? '999px' : '2px'};background:${COLORS[i % COLORS.length]};will-change:transform,opacity`;
    layer.appendChild(p);
    const angle = (Math.PI * 2 * i) / count + Math.random() * 0.5;
    const speed = 120 + Math.random() * 220;
    const dx = Math.cos(angle) * speed; const dy = Math.sin(angle) * speed - 160;
    p.animate([
      { transform: 'translate(0,0) rotate(0deg)', opacity: 1 },
      { transform: `translate(${dx}px, ${dy + 380}px) rotate(${(Math.random() - 0.5) * 720}deg)`, opacity: 0 },
    ], { duration: 1200 + Math.random() * 500, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'forwards' });
  }
  setTimeout(() => layer.remove(), 1900);
}

export const soundsOn = () => { try { return localStorage.getItem('lumen.sounds') === 'on'; } catch { return false; } };
export const setSoundsOn = (on) => { try { localStorage.setItem('lumen.sounds', on ? 'on' : 'off'); } catch { /* private mode */ } };

let ctx = null;
// send: a soft high tick; reply: two gentle notes; error: one low note.
const NOTES = { send: [[880, 0, 0.06]], reply: [[659, 0, 0.12], [988, 0.09, 0.16]], error: [[220, 0, 0.18]] };
export function playSound(kind) {
  if (typeof window === 'undefined' || !soundsOn() || !NOTES[kind]) return;
  try {
    ctx = ctx ?? new (window.AudioContext || window.webkitAudioContext)();
    const now = ctx.currentTime;
    for (const [freq, at, len] of NOTES[kind]) {
      const osc = ctx.createOscillator(); const gain = ctx.createGain();
      osc.type = 'sine'; osc.frequency.value = freq;
      gain.gain.setValueAtTime(0, now + at);
      gain.gain.linearRampToValueAtTime(0.05, now + at + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + at + len);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now + at); osc.stop(now + at + len + 0.02);
    }
  } catch { /* no audio on this device */ }
}
