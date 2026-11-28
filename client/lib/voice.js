// Voice, using only the browser's own speech features (free, nothing sent to Lumen's server).
// Speech recognition exists in Chrome and Edge; reading aloud works in every modern browser.

const SPEECH_LANG = {
  en: 'en-IN', bn: 'bn-IN', hi: 'hi-IN', hinglish: 'en-IN', ta: 'ta-IN', te: 'te-IN', mr: 'mr-IN',
  gu: 'gu-IN', ur: 'ur-IN', es: 'es-ES', fr: 'fr-FR', de: 'de-DE', ar: 'ar-SA', ja: 'ja-JP',
};

// The speech language for a reply-language setting ('auto' = the browser's own language).
export const speechLang = (setting) => SPEECH_LANG[setting] ?? (typeof navigator !== 'undefined' ? navigator.language : 'en-IN');

// Bengali or Devanagari text is read with a matching voice, whatever the setting says.
function langOfText(text, fallback) {
  const chars = [...text];
  if (chars.some((ch) => ch >= 'ঀ' && ch <= '৿')) return 'bn-IN';
  if (chars.some((ch) => ch >= 'ऀ' && ch <= 'ॿ')) return 'hi-IN';
  return fallback;
}

export const canListen = () => typeof window !== 'undefined' && Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
export const canSpeak = () => typeof window !== 'undefined' && 'speechSynthesis' in window;

// Starts listening; onText(text) gets the words so far. Returns a function that stops listening.
export function listen({ lang, onText, onEnd, onError }) {
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  const r = new Recognition();
  r.lang = lang;
  r.interimResults = true;
  r.continuous = false;
  r.onresult = (e) => {
    let text = '';
    for (const result of e.results) text += result[0].transcript;
    onText(text);
  };
  r.onerror = (e) => onError?.(e.error);
  r.onend = () => onEnd?.();
  r.start();
  return () => r.stop();
}

// Mixed-language text ("Tomar exam কবে? It's on Monday") split into runs by script, so each part
// is read by a voice that knows it. Digits, spaces and punctuation stay with the run they are in.
const SCRIPT_LANG = { bn: 'bn-IN', hi: 'hi-IN' };
export function scriptRuns(text, fallbackLang = 'en-IN') {
  const kindOf = (ch) => (ch >= 'ঀ' && ch <= '৿' ? 'bn' : ch >= 'ऀ' && ch <= 'ॿ' ? 'hi' : /[A-Za-z]/.test(ch) ? 'en' : null);
  const runs = [];
  for (const ch of text) {
    const kind = kindOf(ch);
    const last = runs.at(-1);
    if (!last || (kind && last.kind && kind !== last.kind)) runs.push({ kind, text: ch });
    else { last.text += ch; last.kind ??= kind; }
  }
  return runs.filter((r) => r.text.trim()).map((r) => ({
    text: r.text.trim(),
    lang: SCRIPT_LANG[r.kind] ?? (fallbackLang.startsWith('bn') || fallbackLang.startsWith('hi') ? 'en-IN' : fallbackLang),
    kind: r.kind ?? 'en',
  }));
}

// The installed voices for a language (e.g. 'bn' -> every bn-* voice), for the settings picker.
export function voicesFor(prefix) {
  if (!canSpeak()) return [];
  return window.speechSynthesis.getVoices().filter((v) => v.lang.toLowerCase().startsWith(prefix));
}

// Reads a reply aloud. Markdown symbols and code blocks are skipped so they are not spoken.
// voices: { en, bn, hi } voice names chosen in settings. onEnd: called when everything is read
// (used by hands-free conversation to start listening again).
export function speak(text, { lang, rate = 1, voiceName = '', voices = {}, onEnd } = {}) {
  if (!canSpeak()) return false;
  window.speechSynthesis.cancel();
  const plain = text.split('```').filter((_, i) => i % 2 === 0).join(' (code) ').replace(/[*_#`>|]/g, '');
  const all = window.speechSynthesis.getVoices();
  const runs = scriptRuns(plain, langOfText(plain, lang));
  if (!runs.length) { onEnd?.(); return true; }
  runs.forEach((run, i) => {
    const u = new SpeechSynthesisUtterance(run.text);
    u.lang = run.lang;
    u.rate = rate;
    const name = voices[run.kind] || (run.kind === 'en' ? voiceName : '');
    const voice = (name && all.find((v) => v.name === name)) || all.find((v) => v.lang === run.lang);
    if (voice) u.voice = voice;
    if (i === runs.length - 1 && onEnd) { u.onend = () => onEnd(); u.onerror = () => onEnd(); }
    window.speechSynthesis.speak(u);
  });
  return true;
}

export const stopSpeaking = () => { if (canSpeak()) window.speechSynthesis.cancel(); };
