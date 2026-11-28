'use client';
import { numLocale } from '@/lib/format';
import { X as XClose } from 'lucide-react';
// Canvas: a long reply or code opened beside the chat. Edit it by hand, or select a part and ask
// the AI to change only that part. Undo, copy, download, or put it in the message box.
import { useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { Button } from './ui';

const EXT = { js: 'js', javascript: 'js', ts: 'ts', typescript: 'ts', py: 'py', python: 'py', java: 'java', c: 'c', cpp: 'cpp', html: 'html', css: 'css', json: 'json', sql: 'sql', sh: 'sh', bash: 'sh' };

export default function CanvasPanel({ chatId, canvasId, onSwitch, onClose, onInsert }) {
  const [list, setList] = useState([]);
  const [canvas, setCanvas] = useState(null);
  const [content, setContent] = useState('');
  const [title, setTitle] = useState('');
  const [sel, setSel] = useState({ start: 0, end: 0 });
  const [instruction, setInstruction] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const box = useRef(null);
  const dirty = canvas && (content !== canvas.content || title !== canvas.title);

  useEffect(() => { api(`/api/chats/${chatId}/canvases`).then((r) => setList(r.canvases)).catch(() => {}); }, [chatId, canvasId]);
  useEffect(() => {
    setStatus('');
    api(`/api/canvases/${canvasId}`).then((r) => show(r.canvas)).catch((err) => setStatus(err.message));
  }, [canvasId]);

  function show(c, highlight) {
    setCanvas(c);
    setContent(c.content);
    setTitle(c.title);
    if (highlight) {
      requestAnimationFrame(() => {
        const el = box.current;
        if (el) { el.focus(); el.setSelectionRange(highlight.start, highlight.end); }
        setSel(highlight);
      });
    } else setSel({ start: 0, end: 0 });
  }
  const run = async (fn, done) => {
    setBusy(true);
    setStatus('');
    try { await fn(); if (done) setStatus(done); } catch (err) { setStatus(err.message); } finally { setBusy(false); }
  };
  const save = () => run(async () => show((await api(`/api/canvases/${canvasId}`, { method: 'PATCH', body: { content, title: title.trim() || 'Untitled' } })).canvas), 'Saved.');
  const undo = () => run(async () => show((await api(`/api/canvases/${canvasId}/undo`, { method: 'POST' })).canvas), 'Undone.');
  const remove = () => run(async () => {
    if (!window.confirm(`Delete the canvas "${canvas.title}"?`)) return;
    await api(`/api/canvases/${canvasId}`, { method: 'DELETE' });
    onClose();
  });
  async function aiEdit(e) {
    e.preventDefault();
    if (!instruction.trim()) return;
    // The text box keeps its selection while you type the instruction: read it from there.
    const el = box.current;
    const range = el ? { start: el.selectionStart, end: el.selectionEnd } : sel;
    const hasSel = range.end > range.start;
    await run(async () => {
      // Unsaved hand edits are saved first, so the AI works on what is on screen.
      if (dirty) await api(`/api/canvases/${canvasId}`, { method: 'PATCH', body: { content, title: title.trim() || 'Untitled' } });
      const r = await api(`/api/canvases/${canvasId}/ai`, { method: 'POST', body: { instruction: instruction.trim(), ...(hasSel && { start: range.start, end: range.end }) } });
      show(r.canvas, r.changed);
      setInstruction('');
    }, hasSel ? 'Changed the selected part (highlighted). Undo if you don\'t like it.' : 'Changed. Undo if you don\'t like it.');
  }
  function download() {
    const ext = canvas.kind === 'code' ? (EXT[canvas.language.toLowerCase()] ?? 'txt') : 'md';
    const url = URL.createObjectURL(new Blob([content], { type: 'text/plain;charset=utf-8' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: `${(title || 'canvas').replace(/[^\w\- ]+/g, '').trim() || 'canvas'}.${ext}` });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  const selected = sel.end - sel.start;

  return (
    <aside aria-label="Canvas" className="flex w-full shrink-0 flex-col border-l border-line bg-surface-2 dark:bg-stone-950 lg:w-[46%]">
      <div className="flex flex-wrap items-center gap-2 border-b border-stone-200 px-3 py-2 dark:border-stone-800">
        <span aria-hidden>{canvas?.kind === 'code' ? '🧩' : '📝'}</span>
        <input aria-label="Canvas title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120}
          className="min-w-0 flex-1 rounded border border-transparent bg-transparent px-1 font-medium outline-none hover:border-stone-300 focus:border-lumen-400 dark:hover:border-stone-700" />
        {list.length > 1 && (
          <select aria-label="Other canvases in this chat" value={canvasId} onChange={(e) => onSwitch(e.target.value)} className="max-w-[9rem] rounded border border-stone-300 bg-transparent px-1 py-0.5 text-xs dark:border-stone-700">
            {list.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
          </select>
        )}
        <Button variant="ghost" className="px-2 py-1" onClick={onClose} aria-label="Close canvas"><XClose aria-hidden className="h-4 w-4" /></Button>
      </div>
      <div className="flex flex-wrap gap-1 border-b border-stone-200 px-3 py-1.5 text-xs dark:border-stone-800">
        <Button variant={dirty ? 'primary' : 'outline'} className="px-2 py-1 text-xs" disabled={busy || !dirty} onClick={save}>Save</Button>
        <Button variant="ghost" className="px-2 py-1 text-xs" disabled={busy || !canvas?.versions} onClick={undo} title={`${canvas?.versions ?? 0} earlier versions`}>↶ Undo</Button>
        <Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => navigator.clipboard.writeText(content).then(() => setStatus('Copied.')).catch(() => {})}>Copy</Button>
        <Button variant="ghost" className="px-2 py-1 text-xs" onClick={download}>Download</Button>
        <Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => onInsert(content)}>Use in message</Button>
        <Button variant="ghost" className="ml-auto px-2 py-1 text-xs text-red-600" disabled={busy} onClick={remove}>Delete</Button>
      </div>
      <textarea ref={box} aria-label="Canvas text" value={content} spellCheck={canvas?.kind !== 'code'}
        onChange={(e) => setContent(e.target.value)}
        onSelect={(e) => setSel({ start: e.target.selectionStart, end: e.target.selectionEnd })}
        onMouseUp={(e) => setSel({ start: e.target.selectionStart, end: e.target.selectionEnd })}
        onKeyUp={(e) => setSel({ start: e.target.selectionStart, end: e.target.selectionEnd })}
        className={`min-h-0 flex-1 resize-none bg-transparent p-4 outline-none ${canvas?.kind === 'code' ? 'font-mono text-sm leading-6' : 'leading-7'}`} />
      <form onSubmit={aiEdit} className="border-t border-stone-200 p-3 dark:border-stone-800">
        <div className="mb-1 text-xs text-stone-500">{selected > 0 ? `✨ Ask the AI to change the selected part (${selected.toLocaleString(numLocale())} characters)` : '✨ Ask the AI to change the whole canvas, or select a part first'}</div>
        <div className="flex gap-2">
          <input aria-label="What should change" value={instruction} onChange={(e) => setInstruction(e.target.value)} maxLength={1000}
            placeholder={canvas?.kind === 'code' ? 'e.g. add error handling, explain with comments' : 'e.g. make this more formal, shorten this'}
            className="min-w-0 flex-1 rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-lumen-500 dark:border-stone-700 dark:bg-stone-900" />
          <Button type="submit" disabled={busy || instruction.trim().length < 2}>{busy ? '…' : 'Change'}</Button>
        </div>
        {status && <p role="status" className="mt-1 text-xs text-stone-600 dark:text-stone-400">{status}</p>}
      </form>
    </aside>
  );
}
