'use client';
// Lumen's signature orb: a warm diya glow that shows what the assistant is doing.
//   idle       slow breathing
//   thinking   the inner light swirls
//   speaking   pulses with the audio level (pass `level` 0..1, e.g. from an AnalyserNode)
//   listening  ripples spread outwards
// CSS only (keyframes in globals.css), so it costs nothing on low-end phones; reduced-motion and
// low-data mode hold it still.
export default function Orb({ state = 'idle', size = 40, level = 0, className = '', label }) {
  const names = { idle: 'Ready', thinking: 'Thinking', speaking: 'Speaking', listening: 'Listening' };
  return (
    <span role="img" aria-label={label ?? names[state] ?? 'Lumen'} data-state={state}
      className={`orb ${className}`} style={{ '--orb': `${size}px`, '--lvl': Math.max(0, Math.min(1, level)).toFixed(3) }}>
      {state === 'listening' && <><span className="orb-ripple" /><span className="orb-ripple" style={{ animationDelay: '0.8s' }} /></>}
      <span className="orb-core">
        <span className="orb-swirl" />
        <span className="orb-shine" />
      </span>
    </span>
  );
}
