// Phase R: real headlines for scheduled news summaries and the agent, from Google News RSS (free,
// no key) in English, Bengali or Hindi for India. Only titles, sources, times and links are used;
// the AI summarises those and the links go with the answer.
let fetcher = (...a) => fetch(...a);
export function __setNewsFetch(fn) { fetcher = fn ?? ((...a) => fetch(...a)); }

const EDITIONS = { en: { hl: 'en-IN', ceid: 'IN:en' }, bn: { hl: 'bn', ceid: 'IN:bn' }, hi: { hl: 'hi', ceid: 'IN:hi' } };
const decode = (s) => String(s ?? '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/<[^>]+>/g, '').trim();
const tag = (xml, name) => decode(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`, 'i').exec(xml)?.[1] ?? '');

const cache = new Map(); // url -> { at, items }
export function __resetNews() { cache.clear(); }

export async function headlines({ language = 'en', topic = '', limit = 10 } = {}) {
  const ed = EDITIONS[language] ?? EDITIONS.en;
  const params = new URLSearchParams({ hl: ed.hl, gl: 'IN', ceid: ed.ceid });
  const url = topic.trim()
    ? `https://news.google.com/rss/search?${new URLSearchParams({ q: `${topic.trim()} when:1d` })}&${params}`
    : `https://news.google.com/rss?${params}`;
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < 15 * 60_000) return hit.items.slice(0, limit);
  const res = await fetcher(url, { signal: AbortSignal.timeout(10_000), headers: { 'user-agent': 'LumenBot/1.0 (news summary)' } });
  if (!res.ok) throw new Error(`Google News answered ${res.status}`);
  const xml = (await res.text()).slice(0, 2_000_000);
  const items = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(([, item]) => {
    const source = tag(item, 'source');
    let title = tag(item, 'title');
    // Google News titles end with " - <source>".
    if (source && title.endsWith(` - ${source}`)) title = title.slice(0, -(source.length + 3));
    return { title, source, link: tag(item, 'link'), at: tag(item, 'pubDate') ? new Date(tag(item, 'pubDate')).toISOString() : null };
  }).filter((i) => i.title);
  cache.set(url, { at: Date.now(), items });
  return items.slice(0, limit);
}

export const headlinesText = (items) => items.map((h, i) => `${i + 1}. ${h.title}${h.source ? ` (${h.source})` : ''}${h.at ? ` — ${h.at.slice(0, 16).replace('T', ' ')} UTC` : ''}`).join('\n');
