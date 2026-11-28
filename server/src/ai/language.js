// Works out which language (and script) a message is written in, from the characters and, for
// Latin-script text, common romanised Hindi / Bengali words. Cheap, local and good enough to tell
// the AI exactly what to reply in; returns null when it can't tell (short or mixed text).

const SCRIPTS = [
  ['bn', /[ঀ-৿]/g], // Bangla
  ['hi', /[ऀ-ॿ]/g], // Devanagari (Hindi, Marathi, ...: shown to the AI as Hindi/Devanagari)
  ['ta', /[஀-௿]/g],
  ['te', /[ఀ-౿]/g],
  ['gu', /[઀-૿]/g],
  ['ur', /[؀-ۿ]/g], // Arabic script (Urdu or Arabic)
  ['ja', /[぀-ヿ一-鿿]/g],
];

// Frequent words that only appear in romanised Hindi or Bengali chat ("Hinglish", "Banglish").
const HINGLISH = new Set(['hai', 'hain', 'kya', 'nahi', 'nahin', 'mein', 'kaise', 'kaisa', 'bhai', 'acha', 'accha', 'achha', 'karo', 'karna', 'kar', 'hoga', 'tum', 'aap', 'mujhe', 'mera', 'meri', 'yaar', 'kyun', 'kyu', 'batao', 'samjhao', 'thoda', 'bahut', 'abhi', 'kuch', 'woh', 'yeh', 'ho', 'raha', 'rahi', 'gaya', 'chahiye', 'matlab', 'liye']);
const BANGLISH = new Set(['ami', 'tumi', 'apni', 'kemon', 'achi', 'acho', 'achen', 'korbo', 'koro', 'bhalo', 'keno', 'ache', 'nei', 'amar', 'tomar', 'bolo', 'bujhiye', 'dao', 'hobe', 'kintu', 'ekta', 'kichu', 'onek', 'jani', 'chai', 'khub', 'kothay', 'korchi', 'korte', 'parbo', 'bujhte']);

export function detectLanguage(text) {
  const sample = String(text ?? '').slice(0, 2000);
  const letters = sample.match(/\p{L}/gu)?.length ?? 0;
  if (letters < 2) return null;

  let best = null;
  let bestCount = 0;
  for (const [code, re] of SCRIPTS) {
    const count = sample.match(re)?.length ?? 0;
    if (count > bestCount) [best, bestCount] = [code, count];
  }
  // A non-Latin script that makes up a good share of the letters decides it.
  if (best && bestCount / letters >= 0.3) return best;

  const words = sample.toLowerCase().match(/[a-z]+/g) ?? [];
  if (words.length < 2) return null;
  const hits = (set) => words.filter((w) => set.has(w)).length;
  const hinglish = hits(HINGLISH);
  const banglish = hits(BANGLISH);
  if (Math.max(hinglish, banglish) >= 2 || (words.length <= 5 && Math.max(hinglish, banglish) >= 1)) {
    return banglish > hinglish ? 'banglish' : 'hinglish';
  }
  return /^[\x00-\x7F\s]*$/.test(sample) ? 'en' : null;
}
