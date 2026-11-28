'use client';
// Phase S: a sketch pad. Draw a diagram, a maths step or a rough layout and send it with the
// message: it is attached like any picture, and the AI looks at it.
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@/components/ui';

const COLOURS = [['#1c1917', 'Black'], ['#dc2626', 'Red'], ['#2563eb', 'Blue'], ['#16a34a', 'Green'], ['#ca8a04', 'Yellow']];
const SIZES = [['3', 'Thin'], ['6', 'Medium'], ['12', 'Thick']];

export default function SketchPad({ onAdd, onClose }) {
  const canvas = useRef(null);
  const drawing = useRef(null);
  const history = useRef([]);
  const [colour, setColour] = useState(COLOURS[0][0]);
  const [size, setSize] = useState('6');
  const [erase, setErase] = useState(false);
  const [blank, setBlank] = useState(true);
  const [busy, setBusy] = useState(false);

  function undo() {
    const last = history.current.pop();
    if (last) canvas.current.getContext('2d').putImageData(last, 0, 0);
    if (!history.current.length) setBlank(true);
  }

  // Set up once: a new onClose from the parent must not repaint (and wipe) the drawing.
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const c = canvas.current;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, c.width, c.height);
    const onKey = (e) => {
      if (e.key === 'Escape') closeRef.current();
      if ((e.ctrlKey || e.metaKey) && e.key === 'z') { e.preventDefault(); undo(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const point = (e) => {
    const r = canvas.current.getBoundingClientRect();
    return [(e.clientX - r.left) * (canvas.current.width / r.width), (e.clientY - r.top) * (canvas.current.height / r.height)];
  };
  function move(e) {
    if (!drawing.current) return;
    const ctx = canvas.current.getContext('2d');
    const [x, y] = point(e);
    ctx.strokeStyle = erase ? '#ffffff' : colour;
    ctx.lineWidth = Number(size) * (erase ? 3 : 1);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(...drawing.current);
    ctx.lineTo(x + 0.01, y);
    ctx.stroke();
    drawing.current = [x, y];
    setBlank(false);
  }
  function down(e) {
    e.preventDefault();
    canvas.current.setPointerCapture?.(e.pointerId);
    const ctx = canvas.current.getContext('2d');
    history.current.push(ctx.getImageData(0, 0, canvas.current.width, canvas.current.height));
    if (history.current.length > 30) history.current.shift();
    drawing.current = point(e);
    move(e);
  }
  const up = () => { drawing.current = null; };
  function clear() {
    const ctx = canvas.current.getContext('2d');
    history.current.push(ctx.getImageData(0, 0, canvas.current.width, canvas.current.height));
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.current.width, canvas.current.height);
    setBlank(true);
  }
  async function add() {
    setBusy(true);
    const blob = await new Promise((resolve) => { canvas.current.toBlob(resolve, 'image/png'); });
    if (blob) onAdd(new File([blob], `sketch-${Date.now()}.png`, { type: 'image/png' }));
    onClose();
  }

  // Into <body>: the composer has backdrop-blur, which would trap a fixed overlay inside it.
  return createPortal(
    <div className="fixed inset-0 z-50 grid animate-fade-in place-items-center bg-stone-950/40 p-3 backdrop-blur-[2px]" role="dialog" aria-modal="true" aria-label="Sketch pad">
      <div className="w-full max-w-3xl space-y-2 rounded-2xl border border-line bg-surface-2 p-3 shadow-lg animate-fade-up">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="mr-auto font-semibold">🎨 Sketch pad</h2>
          <div role="group" aria-label="Colour" className="flex gap-1">
            {COLOURS.map(([c, name]) => (
              <button key={c} type="button" aria-label={name} aria-pressed={!erase && colour === c} onClick={() => { setColour(c); setErase(false); }}
                className={`h-7 w-7 rounded-full border-2 ${!erase && colour === c ? 'border-lumen-500 ring-2 ring-lumen-300' : 'border-stone-300'}`} style={{ background: c }} />
            ))}
          </div>
          <select aria-label="Pen size" value={size} onChange={(e) => setSize(e.target.value)} className="rounded-lg border border-stone-300 bg-white px-2 py-1 text-sm dark:border-stone-700 dark:bg-stone-950">
            {SIZES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
          <Button variant="outline" aria-pressed={erase} onClick={() => setErase(!erase)} className="px-2 py-1 text-sm">🧽 Eraser</Button>
          <Button variant="outline" onClick={undo} className="px-2 py-1 text-sm">↶ Undo</Button>
          <Button variant="outline" onClick={clear} className="px-2 py-1 text-sm">Clear</Button>
        </div>
        <canvas ref={canvas} width={1200} height={750} aria-label="Drawing area"
          onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
          className="w-full touch-none rounded-lg border border-stone-300 bg-white dark:border-stone-700" style={{ cursor: erase ? 'cell' : 'crosshair' }} />
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={add} disabled={blank || busy}>Add to message</Button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
