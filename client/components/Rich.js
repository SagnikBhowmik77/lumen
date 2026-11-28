'use client';
import { numLocale } from '@/lib/format';
// A reply, drawn richly: Markdown with math (KaTeX), Mermaid diagrams and mind maps, charts, small
// tools (widgets), code blocks with Copy and Run, and tables with CSV / Excel download.
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { hasMath, katexReady, loadKatex, markdownWithMath, splitSegments } from '@/lib/richText';
import { RUNNABLE, runCode } from '@/lib/runCode';
import { download, rowsToCsv, rowsToXlsx, tableRows } from '@/lib/xlsx';
import { useSite } from '@/lib/site';
import { useLowData } from '@/lib/lowData';
import { Check, Copy, Download, Maximize2, Minus, Play, Plus, WrapText, X } from 'lucide-react';
import { Button, IconButton, cn } from './ui';
import Widget from './Widgets';
import { Choices, WritingFeedback } from './ModeTools';
import { StoryVote } from './RoomTools';

// Markdown parts. Tables get their own download buttons.
function MarkdownPart({ text }) {
  const math = hasMath(text);
  const [mathReady, setMathReady] = useState(() => katexReady());
  useEffect(() => { if (math && !mathReady) loadKatex().then(() => setMathReady(true)).catch(() => {}); }, [math, mathReady]);
  // mathReady: drawn again once KaTeX has loaded.
  const html = useMemo(() => markdownWithMath(text), [text, mathReady]);
  const ref = useRef(null);
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    root.querySelectorAll('table').forEach((table, i) => {
      if (table.previousElementSibling?.dataset?.tableTools) return;
      const bar = document.createElement('div');
      bar.dataset.tableTools = '1';
      bar.className = 'not-prose mb-1 flex justify-end gap-1 text-xs';
      for (const [label, make] of [['CSV', 'csv'], ['Excel', 'xlsx']]) {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = label;
        b.setAttribute('aria-label', `Download table ${i + 1} as ${make === 'csv' ? 'CSV' : 'Excel'}`);
        b.className = 'h-6 rounded-md border border-line bg-surface-2 px-2 text-ink-2 transition hover:border-line-strong hover:text-ink';
        b.onclick = () => {
          const rows = tableRows(table);
          if (make === 'csv') download(new Blob([rowsToCsv(rows)], { type: 'text/csv;charset=utf-8' }), `table-${i + 1}.csv`);
          else download(rowsToXlsx(rows), `table-${i + 1}.xlsx`);
        };
        bar.append(b);
      }
      table.before(bar);
    });
  }, [html]);
  return <div ref={ref} className="md" dangerouslySetInnerHTML={{ __html: html }} />;
}

let mermaidLoad = null;
function Mermaid({ code }) {
  const id = useId().replace(/[^\w]/g, '');
  const [svg, setSvg] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    mermaidLoad ??= import('mermaid').then((m) => m.default);
    mermaidLoad.then(async (mermaid) => {
      mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: document.documentElement.classList.contains('dark') ? 'dark' : 'default' });
      const out = await mermaid.render(`mmd${id}`, code);
      if (live) { setSvg(out.svg); setError(''); }
    }).catch((err) => { if (live) setError(err?.message?.split('\n')[0] || 'This diagram could not be drawn'); });
    return () => { live = false; };
  }, [code, id]);
  const [zoom, setZoom] = useState(1);
  const [full, setFull] = useState(false);
  useEffect(() => {
    if (!full) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setFull(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [full]);
  if (error) return <div className="my-3 rounded-lg border border-warning/30 bg-warning/10 p-3 text-xs text-ink"><p>Couldn&apos;t draw this diagram ({error}). Here is its text:</p><pre className="mt-1 whitespace-pre-wrap font-mono">{code}</pre></div>;
  const tools = svg && (
    <div className="mb-1.5 flex items-center justify-end gap-0.5 text-xs text-ink-2">
      <IconButton label="Zoom out" size="icon-sm" className="h-7 w-7" onClick={() => setZoom((z) => Math.max(0.5, +(z - 0.25).toFixed(2)))}><Minus className="h-4 w-4" /></IconButton>
      <span className="tabular w-10 text-center" aria-label="Zoom level">{Math.round(zoom * 100)}%</span>
      <IconButton label="Zoom in" size="icon-sm" className="h-7 w-7" onClick={() => setZoom((z) => Math.min(4, +(z + 0.25).toFixed(2)))}><Plus className="h-4 w-4" /></IconButton>
      <IconButton label={full ? 'Close full screen' : 'Full screen'} size="icon-sm" className="h-7 w-7" onClick={() => setFull((f) => !f)}>{full ? <X className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}</IconButton>
      <IconButton label="Download diagram as SVG" size="icon-sm" className="h-7 w-7" onClick={() => download(new Blob([svg], { type: 'image/svg+xml' }), 'diagram.svg')}><Download className="h-4 w-4" /></IconButton>
    </div>
  );
  const figure = (
    <figure role="img" aria-label="Diagram" className={`not-prose overflow-auto rounded-xl border border-line bg-surface-2 p-3 [&_svg]:mx-auto [&_svg]:h-auto ${full ? 'max-h-[85vh]' : 'my-1 max-h-[70vh]'} ${zoom === 1 ? '[&_svg]:max-w-full' : ''}`}>
      <div style={zoom === 1 ? undefined : { width: `${zoom * 100}%` }} className={zoom === 1 ? '' : '[&_svg]:!max-w-none [&_svg]:w-full'} dangerouslySetInnerHTML={{ __html: svg || '<p class="text-xs text-ink-3 animate-pulse">Drawing…</p>' }} />
    </figure>
  );
  if (full) {
    return (
      <div role="dialog" aria-modal="true" aria-label="Diagram, full screen" className="fixed inset-0 z-50 flex flex-col bg-stone-950/60 p-4 backdrop-blur-[2px]">
        <div className="mx-auto w-full max-w-6xl rounded-2xl border border-line bg-surface-3 p-3 shadow-lg">{tools}{figure}</div>
      </div>
    );
  }
  return <div className="my-3">{tools}{figure}</div>;
}

// Chart series: the Diya accent first, then distinct hues that read in light and dark.
const COLORS = ['#E8890C', '#0E9F8E', '#6366F1', '#E5484D', '#0EA5E9', '#B45309', '#C026D3', '#65A30D'];
function Chart({ spec }) {
  const labels = (spec.labels ?? []).map(String).slice(0, 40);
  const series = (spec.series ?? []).slice(0, 8).map((s) => ({ name: String(s.name ?? ''), data: (s.data ?? []).map(Number).slice(0, labels.length) }));
  if (!labels.length || !series.length) return null;
  const W = 600; const H = 300; const P = { l: 48, r: 12, t: 12, b: 48 };
  const max = Math.max(1, ...series.flatMap((s) => s.data.filter(Number.isFinite)));
  const y = (v) => P.t + (H - P.t - P.b) * (1 - v / max);
  const band = (W - P.l - P.r) / labels.length;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => max * f);
  let body;
  if (spec.type === 'pie') {
    const data = series[0].data;
    const sum = data.reduce((a, b) => a + (b > 0 ? b : 0), 0) || 1;
    let angle = -Math.PI / 2;
    body = data.map((v, i) => {
      const a = (Math.max(0, v) / sum) * Math.PI * 2;
      const [x1, y1] = [300 + 110 * Math.cos(angle), 140 + 110 * Math.sin(angle)];
      angle += a;
      const [x2, y2] = [300 + 110 * Math.cos(angle), 140 + 110 * Math.sin(angle)];
      return <path key={i} d={`M300,140 L${x1},${y1} A110,110 0 ${a > Math.PI ? 1 : 0} 1 ${x2},${y2} Z`} fill={COLORS[i % 8]}><title>{`${labels[i]}: ${v} (${Math.round((v / sum) * 100)}%)`}</title></path>;
    });
  } else {
    body = (
      <>
        {ticks.map((t) => <g key={t}><line x1={P.l} x2={W - P.r} y1={y(t)} y2={y(t)} stroke="currentColor" opacity="0.12" /><text x={P.l - 6} y={y(t) + 4} textAnchor="end" fontSize="10" fill="currentColor" opacity="0.7">{Number(t.toPrecision(3)).toLocaleString(numLocale())}</text></g>)}
        {labels.map((l, i) => <text key={l + i} x={P.l + band * (i + 0.5)} y={H - P.b + 16} textAnchor="middle" fontSize="10" fill="currentColor" opacity="0.8">{l.length > 12 ? `${l.slice(0, 11)}…` : l}</text>)}
        {spec.type === 'line'
          ? series.map((s, k) => <polyline key={k} fill="none" stroke={COLORS[k % 8]} strokeWidth="2.5" points={s.data.map((v, i) => `${P.l + band * (i + 0.5)},${y(v || 0)}`).join(' ')} />)
          : series.map((s, k) => s.data.map((v, i) => {
            const w = (band * 0.8) / series.length;
            return <rect key={`${k}-${i}`} x={P.l + band * i + band * 0.1 + w * k} y={y(Math.max(0, v || 0))} width={w - 1} height={Math.max(0, H - P.b - y(Math.max(0, v || 0)))} fill={COLORS[k % 8]} rx="2"><title>{`${s.name ? `${s.name}, ` : ''}${labels[i]}: ${v}`}</title></rect>;
          }))}
      </>
    );
  }
  const legend = spec.type === 'pie' ? labels.map((l, i) => [l, COLORS[i % 8]]) : series.map((s, k) => [s.name, COLORS[k % 8]]).filter(([n]) => n);
  return (
    <figure className="not-prose my-3 rounded-xl border border-line bg-surface-2 p-4 text-ink">
      {spec.title && <figcaption className="mb-1 text-sm font-medium">{spec.title}</figcaption>}
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={spec.title || 'Chart'} className="h-auto w-full">{body}</svg>
      {legend.length > 0 && <ul className="mt-1 flex flex-wrap gap-3 text-xs">{legend.map(([n, c]) => <li key={n} className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: c }} />{n}</li>)}</ul>}
      <details className="mt-1 text-xs"><summary className="cursor-pointer text-ink-3 hover:text-ink">Numbers</summary>
        <table className="mt-1"><thead><tr><th className="pr-3 text-left" />{series.map((s, k) => <th key={k} className="pr-3 text-left">{s.name || 'Value'}</th>)}</tr></thead>
          <tbody>{labels.map((l, i) => <tr key={l + i}><td className="pr-3">{l}</td>{series.map((s, k) => <td key={k} className="pr-3 tabular-nums">{s.data[i]}</td>)}</tr>)}</tbody></table>
      </details>
    </figure>
  );
}

// Syntax colours from Shiki, loaded only when a finished code block appears (not in low-data mode).
// Both themes are rendered at once as CSS variables; globals.css picks one for light or dark.
let shikiLoad = null;
function useHighlighted(code, lang, enabled) {
  const [html, setHtml] = useState('');
  useEffect(() => {
    if (!enabled || !code || code.length > 40_000) { setHtml(''); return undefined; }
    let live = true;
    shikiLoad ??= import('shiki');
    shikiLoad.then(({ codeToHtml }) => codeToHtml(code, { lang: (lang || 'text').toLowerCase(), themes: { light: 'github-light', dark: 'github-dark-dimmed' }, defaultColor: false }))
      .then((out) => { if (live) setHtml(out); })
      .catch(() => { if (live) setHtml(''); });
    return () => { live = false; };
  }, [code, lang, enabled]);
  return html;
}

function CodeBlock({ lang, code, done = true }) {
  const { feature } = useSite();
  const lowData = useLowData();
  const [copied, setCopied] = useState(false);
  const [wrap, setWrap] = useState(false);
  const [result, setResult] = useState(null);
  const [running, setRunning] = useState(false);
  const runnable = RUNNABLE[lang] && feature('run_code');
  const html = useHighlighted(code, lang, done && !lowData);
  async function run() {
    setRunning(true);
    setResult(null);
    setResult(await runCode(lang, code));
    setRunning(false);
  }
  const pre = cn('code-body overflow-x-auto p-4 font-mono text-[0.84rem] leading-6 text-ink', wrap && 'whitespace-pre-wrap break-words [&_pre]:whitespace-pre-wrap');
  return (
    <div className="not-prose my-4 overflow-hidden rounded-xl border border-line bg-surface-1">
      <div className="flex h-9 items-center gap-1 border-b border-line pl-3.5 pr-1.5 text-xs text-ink-3">
        <span className="font-mono lowercase">{lang || 'text'}</span>
        <span className="ml-auto" />
        <IconButton label={wrap ? 'Stop wrapping lines' : 'Wrap long lines'} size="icon-sm" className={cn('h-7 w-7', wrap && 'text-lumen-600 dark:text-lumen-400')} aria-pressed={wrap} onClick={() => setWrap((w) => !w)}><WrapText className="h-4 w-4" /></IconButton>
        <Button size="xs" variant="ghost" className="h-7 gap-1 px-2 text-xs" onClick={() => navigator.clipboard.writeText(code).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }).catch(() => {})}>
          {copied ? <><Check aria-hidden className="h-3.5 w-3.5 text-success" />Copied</> : <><Copy aria-hidden className="h-3.5 w-3.5" />Copy</>}
        </Button>
        {runnable && (
          <Button size="xs" variant="subtle" className="h-7 gap-1 px-2.5" onClick={run} loading={running} aria-label={`Run this ${RUNNABLE[lang]} code`}>
            {!running && <Play aria-hidden className="h-3 w-3 fill-current" />}{running ? (RUNNABLE[lang] === 'python' ? 'Starting Python…' : 'Running…') : 'Run'}
          </Button>
        )}
      </div>
      {html ? <div className={pre} dangerouslySetInnerHTML={{ __html: html }} /> : <pre className={pre}><code>{code}</code></pre>}
      {result && (
        <div aria-label="Output" className="border-t border-line bg-stone-900 p-4 font-mono text-xs text-stone-100 dark:bg-stone-950">
          <div className="mb-1.5 text-2xs uppercase tracking-wider text-stone-400">Output (ran in your browser)</div>
          <pre className="whitespace-pre-wrap">{result.output || (result.ok ? '(no output)' : '')}</pre>
          {result.error && <pre className="whitespace-pre-wrap text-red-300">{result.error}</pre>}
        </div>
      )}
    </div>
  );
}

// context: { question (the message this reply answers), onChoice (send a story choice) }.
export function RichMarkdown({ text, chatId, messageId, streaming, context = {} }) {
  const segments = useMemo(() => splitSegments(text ?? ''), [text]);
  let widgetIndex = -1;
  return (
    <>
      {segments.map((seg, i) => {
        if (seg.type === 'md') return <MarkdownPart key={i} text={seg.text} />;
        if (seg.lang === 'widget') widgetIndex++;
        // Unfinished blocks (still streaming) are shown as plain code until they are complete.
        if (!seg.closed || streaming) return <CodeBlock key={i} lang={seg.lang} code={seg.code} done={false} />;
        if (seg.lang === 'mermaid') return <Mermaid key={i} code={seg.code} />;
        if (seg.lang === 'choices' || seg.lang === 'feedback') {
          let spec = null;
          try { spec = JSON.parse(seg.code); } catch { /* not JSON */ }
          if (!spec) return <CodeBlock key={i} lang={seg.lang} code={seg.code} />;
          if (seg.lang === 'choices' && context.roomVote && Array.isArray(spec)) return <StoryVote key={i} chatId={chatId} messageId={messageId} items={spec.map(String).slice(0, 5)} onChoice={context.onChoice} />;
          return seg.lang === 'choices' ? <Choices key={i} items={spec} onChoice={context.onChoice} /> : <WritingFeedback key={i} spec={spec} original={context.question ?? ''} />;
        }
        if (seg.lang === 'chart' || seg.lang === 'widget') {
          let spec = null;
          try { spec = JSON.parse(seg.code); } catch { /* not JSON */ }
          if (!spec) return <CodeBlock key={i} lang={seg.lang} code={seg.code} />;
          return seg.lang === 'chart' ? <Chart key={i} spec={spec} /> : <Widget key={i} spec={spec} chatId={chatId} messageId={messageId} index={widgetIndex} />;
        }
        return <CodeBlock key={i} lang={seg.lang} code={seg.code} />;
      })}
    </>
  );
}
