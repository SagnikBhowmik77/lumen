// Shared by the popup, options page and background worker.
export const DEFAULTS = { apiUrl: 'http://localhost:8760', appUrl: 'http://localhost:5230', apiKey: '' };

export async function getSettings() {
  const s = await chrome.storage.local.get(DEFAULTS);
  return { ...DEFAULTS, ...s, apiUrl: (s.apiUrl || DEFAULTS.apiUrl).replace(/\/+$/, ''), appUrl: (s.appUrl || DEFAULTS.appUrl).replace(/\/+$/, '') };
}

export const originPattern = (url) => `${new URL(url).origin}/*`;

// Calls the Lumen API with the personal key. Errors carry the server's code and message.
export async function api(path, { method = 'GET', body } = {}) {
  const { apiUrl, apiKey } = await getSettings();
  if (!apiKey) throw Object.assign(new Error('Add your Lumen API key in the extension settings first.'), { code: 'no_key' });
  let res;
  try {
    res = await fetch(`${apiUrl}${path}`, {
      method,
      headers: { authorization: `Bearer ${apiKey}`, ...(body && { 'content-type': 'application/json' }) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw Object.assign(new Error('Cannot reach Lumen. Check the address in settings and your connection.'), { code: 'offline' });
  }
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) throw Object.assign(new Error(data?.error?.message || `Lumen answered ${res.status}`), { code: data?.error?.code || 'http_' + res.status, status: res.status });
  return data;
}

// A small, safe Markdown renderer for replies: HTML is escaped first, then bold, italics, code,
// headings, lists and links (http/https only) are turned on.
export function renderMarkdown(md) {
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const inline = (s) => esc(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
  const out = []; let list = null; let code = null;
  for (const line of md.replace(/\r/g, '').split('\n')) {
    if (line.startsWith('```')) {
      if (code === null) { code = []; } else { out.push(`<pre><code>${esc(code.join('\n'))}</code></pre>`); code = null; }
      continue;
    }
    if (code !== null) { code.push(line); continue; }
    const li = line.match(/^\s*(?:[-*•]|\d+[.)])\s+(.*)$/);
    if (li) {
      const kind = /^\s*\d/.test(line) ? 'ol' : 'ul';
      if (list !== kind) { if (list) out.push(`</${list}>`); out.push(`<${kind}>`); list = kind; }
      out.push(`<li>${inline(li[1])}</li>`);
      continue;
    }
    if (list) { out.push(`</${list}>`); list = null; }
    const h = line.match(/^(#{1,4})\s+(.*)$/);
    if (h) out.push(`<h4>${inline(h[2])}</h4>`);
    else if (line.trim()) out.push(`<p>${inline(line)}</p>`);
  }
  if (list) out.push(`</${list}>`);
  if (code !== null) out.push(`<pre><code>${esc(code.join('\n'))}</code></pre>`);
  return out.join('');
}
