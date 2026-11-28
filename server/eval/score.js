// Phase P: how one answer from the evaluation set is checked. Plain rules, no AI judge, so a
// score change always means the answers changed.
//   includes: at least one of these must appear (case-insensitive)
//   maxWords: the answer must not be longer
//   script:   most letters must be in this script (bengali / devanagari / latin)
//   needsCode / needsList / needsTable: a code block / a bullet list / a Markdown table
const SCRIPTS = { bengali: /[ঀ-৿]/g, devanagari: /[ऀ-ॿ]/g, latin: /[A-Za-z]/g };

export function scriptShare(text, script) {
  const letters = (text.match(/[\p{L}\p{M}]/gu) ?? []).length;
  return letters ? (text.match(SCRIPTS[script]) ?? []).length / letters : 0;
}

export function scoreAnswer(item, text) {
  const failures = [];
  const t = String(text ?? '');
  const words = t.split(/\s+/).filter(Boolean).length;
  if (!t.trim()) failures.push('empty answer');
  if (item.includes?.length && !item.includes.some((s) => t.toLowerCase().includes(s.toLowerCase()))) failures.push(`missing one of: ${item.includes.join(' / ')}`);
  if (item.maxWords && words > item.maxWords) failures.push(`too long: ${words} words (max ${item.maxWords})`);
  if (item.script && scriptShare(t, item.script) < 0.6) failures.push(`not mostly in ${item.script} script (${Math.round(scriptShare(t, item.script) * 100)}%)`);
  if (item.needsCode && !/```/.test(t)) failures.push('no code block');
  if (item.needsList && !/^\s*([-*•]|\d+\.)\s+/m.test(t)) failures.push('no list');
  if (item.needsTable && !/^\s*\|.+\|\s*$/m.test(t)) failures.push('no table');
  return { id: item.id, pass: failures.length === 0, failures, words };
}

export function summarise(results, previous = null) {
  const passed = results.filter((r) => r.pass).length;
  const rate = results.length ? passed / results.length : 0;
  const prevRate = previous?.summary?.rate ?? null;
  const newlyFailing = previous ? results.filter((r) => !r.pass && previous.results?.find((p) => p.id === r.id)?.pass).map((r) => r.id) : [];
  return {
    total: results.length, passed, rate: Math.round(rate * 1000) / 1000, previousRate: prevRate,
    // A drop of more than 5 points from the previous run is a warning (exit code 1).
    drop: prevRate != null && rate < prevRate - 0.05, newlyFailing,
  };
}
