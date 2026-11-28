'use client';
// Splitting a reply into plain Markdown and special fenced blocks (```mermaid, ```chart, ```widget,
// code), and Markdown -> safe HTML with LaTeX math rendered by KaTeX.
import { marked } from 'marked';
import DOMPurify from 'dompurify';
// Phase P: KaTeX is loaded the first time a reply may have math (it is a large library).
let katex = null;
let katexLoading = null;
export const katexReady = () => Boolean(katex);
export function loadKatex() {
  katexLoading ??= import('katex').then((m) => { katex = m.default; return katex; });
  return katexLoading;
}
// Might this text have math ($…$, $…$, \(…\), \[…\])? A cheap check; "$5 and $10" also says yes.
export const hasMath = (text) => /\$[^$\n]+\$|\\\(|\\\[/.test(String(text ?? ''));

// [{ type: 'md', text } | { type: 'code', lang, code, closed }]
export function splitSegments(text) {
  const out = [];
  const re = /```([\w+#.-]*)[ \t]*\n([\s\S]*?)(```|$)/g;
  let last = 0;
  let m;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push({ type: 'md', text: text.slice(last, m.index) });
    out.push({ type: 'code', lang: m[1].toLowerCase(), code: m[2].replace(/\n$/, ''), closed: m[3] === '```' });
    last = re.lastIndex;
    if (m[0].length === 0) re.lastIndex++;
  }
  if (last < text.length) out.push({ type: 'md', text: text.slice(last) });
  return out;
}

const renderMath = (tex, display) => {
  // Not loaded yet: shown as code for a moment, drawn properly once KaTeX arrives.
  if (!katex) return `<code>${tex.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]))}</code>`;
  try {
    return katex.renderToString(tex, { displayMode: display, throwOnError: false, strict: 'ignore', output: 'htmlAndMathml', trust: false });
  } catch {
    return `<code>${tex.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]))}</code>`;
  }
};

// Markdown with $…$ / $$…$$ math. Inline code is protected first, so "$5" inside `code` stays.
// "$5 and $10" (money) is not math: inline math must not start or end with a space or be only digits.
export function markdownWithMath(text) {
  const keep = [];
  const hold = (html) => `\u0000${keep.push(html) - 1}\u0000`;
  let src = String(text ?? '').replace(/`[^`\n]+`/g, (m) => hold(marked.parseInline(m)));
  src = src.replace(/\$\$([\s\S]+?)\$\$/g, (_, tex) => hold(renderMath(tex.trim(), true)));
  src = src.replace(/\\\[([\s\S]+?)\\\]/g, (_, tex) => hold(renderMath(tex.trim(), true)));
  src = src.replace(/\\\((.+?)\\\)/g, (_, tex) => hold(renderMath(tex.trim(), false)));
  src = src.replace(/(^|[^\\$\w])\$(?!\s)([^$\n]+?)(?<!\s)\$(?![\w$])/g, (m, pre, tex) => (/^[\d.,\s]+$/.test(tex) ? m : pre + hold(renderMath(tex, false))));
  let html = marked.parse(src, { breaks: true });
  html = html.replace(/\u0000(\d+)\u0000/g, (_, i) => keep[Number(i)]);
  return DOMPurify.sanitize(html, { ADD_TAGS: ['semantics', 'annotation'], ADD_ATTR: ['encoding'] });
}
