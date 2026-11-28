// "Search the web" for a message. First choice: Google Search grounding inside Gemini (sources come
// back with the answer). On the free Gemini tier Google refuses that tool (seen live: HTTP 429
// "exceeded your current quota" only when the tool is on), so Lumen then searches Wikipedia's free
// public API (no key) and answers from the articles it finds, with them as sources.
// Only the person's question is sent to Wikipedia, and only when they switch search on.
const realFetch = (...args) => fetch(...args);
let fetchImpl = realFetch;
// Tests swap in a fake Wikipedia.
export function __setWebFetch(fn) { fetchImpl = fn ?? realFetch; }

// After Google refuses search on the app's shared key, don't ask again for 12 hours.
let googleBlockedUntil = 0;
export const googleSearchAvailable = (ownKey) => ownKey || Date.now() > googleBlockedUntil;
export function markGoogleSearchUnavailable(ownKey) {
  if (!ownKey) googleBlockedUntil = Date.now() + 12 * 3600_000;
}
export function __resetSearch() { googleBlockedUntil = 0; }

// Wikipedias Lumen searches in, by the language the person wrote in.
const WIKI_LANGS = { bn: 'bn', hi: 'hi', ta: 'ta', te: 'te', mr: 'mr', gu: 'gu', ur: 'ur', es: 'es', fr: 'fr', de: 'de', ar: 'ar', ja: 'ja' };
const USER_AGENT = 'LumenChat/1.0 (educational chat assistant)';

async function getJson(url) {
  const res = await fetchImpl(url, { headers: { 'user-agent': USER_AGENT, accept: 'application/json' }, signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`Wikipedia answered HTTP ${res.status}`);
  return res.json();
}

// A question -> search keywords. Wikipedia's search matches words, so a full sentence such as
// "When was the Howrah Bridge opened? One sentence." finds unrelated pages (seen live), while
// "Howrah Bridge opened" finds the right one. English filler words and answer-format requests
// are dropped; other scripts (Bengali, Hindi, …) are kept as written.
const FILLER = new Set(('a an the is are was were be been being am do does did of in on at to for from by with about into over '
  + 'what when where who whom whose which why how and or but if then than that this these those it its it\'s i me my we our you your '
  + 'he she they them their his her can could would should will shall may might must please tell explain describe give show list '
  + 'find search look up know need want let us brief briefly short shortly one two three sentence sentences line lines word words '
  + 'answer reply simple simply detail detailed quick quickly today now latest current recent much many some any there here').split(' '));
export function searchTerms(question) {
  const cleaned = question.replace(/https?:\/\/\S+/g, ' ')
    .replace(/\b(in|with)\s+(one|a|two|three|\d+)\s+(short\s+)?(sentences?|lines?|words?|paragraphs?)\b/gi, ' ')
    .replace(/[?!.,;:"“”'‘’()[\]{}]/g, ' ');
  const words = cleaned.split(/\s+/).filter(Boolean);
  const kept = words.filter((w) => !/^[a-z']+$/i.test(w) || !FILLER.has(w.toLowerCase()));
  return (kept.length ? kept : words).join(' ').slice(0, 250);
}

// Up to `limit` articles: [{ title, url, text }] (the article's opening section, plain text).
export async function searchWikipedia(question, language = 'en', limit = 3) {
  const lang = WIKI_LANGS[language] ?? 'en';
  const base = `https://${lang}.wikipedia.org/w/api.php`;
  const q = searchTerms(question);
  if (!q) return [];
  const search = await getJson(`${base}?${new URLSearchParams({ action: 'query', list: 'search', srsearch: q, srlimit: String(limit), format: 'json', utf8: '1' })}`);
  const hits = search?.query?.search ?? [];
  if (!hits.length) return lang === 'en' ? [] : searchWikipedia(question, 'en', limit);
  const ids = hits.map((h) => h.pageid).join('|');
  const pages = await getJson(`${base}?${new URLSearchParams({ action: 'query', prop: 'extracts|info', inprop: 'url', exintro: '1', explaintext: '1', pageids: ids, format: 'json' })}`);
  const byId = pages?.query?.pages ?? {};
  return hits.map((h) => byId[h.pageid]).filter((p) => p?.extract?.trim()).map((p) => ({
    title: p.title,
    url: p.fullurl ?? `https://${lang}.wikipedia.org/?curid=${p.pageid}`,
    text: p.extract.replace(/\n{2,}/g, '\n').slice(0, 2500),
  }));
}

// Links in a message: YouTube videos (the AI watches them) and other web pages (the AI reads them).
const URL_RE = /https?:\/\/[^\s<>"')\]]+/gi;
const YT_RE = /^https?:\/\/(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?[^#]*v=|shorts\/|live\/)|youtu\.be\/)([\w-]{11})/i;
export function linksIn(text) {
  const urls = [...new Set((text.match(URL_RE) ?? []).map((u) => u.replace(/[.,;:!?]+$/, '')))];
  const youtube = [];
  const pages = [];
  for (const u of urls) {
    const yt = YT_RE.exec(u);
    if (yt) youtube.push(`https://www.youtube.com/watch?v=${yt[1]}`);
    else pages.push(u);
  }
  // Gemini takes up to 10 videos and 20 URLs per request; fewer keeps the free quota.
  return { youtube: [...new Set(youtube)].slice(0, 2), pages: pages.slice(0, 5) };
}
