// Phase P: run the evaluation set against the REAL AI with the app's own system prompt, after
// every prompt change, to catch quality drops.
//   node scripts/eval.mjs                 all 50 questions (uses 50 requests of the free quota)
//   node scripts/eval.mjs --limit 10      the first 10
//   node scripts/eval.mjs --only bn-      questions whose id starts with "bn-"
//   node scripts/eval.mjs --model gemini-3.5-flash-lite --delay 4000
// Writes eval/reports/<time>.json and compares with the previous report (exit code 1 on a drop).
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { scoreAnswer, summarise } from '../eval/score.js';

const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
const limit = Number(arg('limit', 1000));
const only = arg('only', '');
const model = arg('model', '');
const delay = Number(arg('delay', 2500));

const { config } = await import('../src/config.js');
const { getProvider } = await import('../src/ai/provider.js');
const { buildSystemPrompt } = await import('../src/services/prompt.service.js');
const { detectLanguage } = await import('../src/ai/language.js');
if (!config.ai.gemini.apiKey) { console.error('GEMINI_API_KEY is not set (server/.env).'); process.exit(2); }

const dir = fileURLToPath(new URL('../eval/', import.meta.url));
const items = JSON.parse(readFileSync(`${dir}questions.json`, 'utf8')).filter((q) => q.id.startsWith(only)).slice(0, limit);
const provider = getProvider();
// A stand-in user: the AI layer only reads settings and the optional own key from it.
const user = { _id: '000000000000000000000000', name: 'Eval', settings: {}, role: 'user' };
const results = [];
for (const [i, item] of items.entries()) {
  const system = buildSystemPrompt({ userName: undefined, detectedLanguage: detectLanguage(item.q), now: new Date() });
  let text = ''; let error = null; let ms = 0; let used = '';
  try {
    const r = await provider.streamChat({ user, system, turns: [{ role: 'user', text: item.q }], ...(model && { model }) });
    text = r.text; ms = r.latencyMs; used = r.model;
  } catch (err) { error = err.code ?? err.message; }
  const s = error ? { id: item.id, pass: false, failures: [`AI error: ${error}`], words: 0 } : scoreAnswer(item, text);
  results.push({ ...s, model: used, latencyMs: ms, answer: text.slice(0, 1500) });
  console.log(`${String(i + 1).padStart(2)}/${items.length} ${s.pass ? 'PASS' : 'FAIL'} ${item.id}${s.pass ? '' : `  — ${s.failures.join('; ')}`}`);
  if (error === 'ai_quota_exhausted') { console.error('Free quota used up: stopping.'); break; }
  if (i < items.length - 1) await new Promise((r) => setTimeout(r, delay));
}

mkdirSync(`${dir}reports`, { recursive: true });
const previousFile = readdirSync(`${dir}reports`).filter((f) => f.endsWith('.json')).sort().at(-1);
const previous = previousFile ? JSON.parse(readFileSync(`${dir}reports/${previousFile}`, 'utf8')) : null;
const summary = summarise(results, previous && previous.filter === only ? previous : null);
const report = { at: new Date().toISOString(), filter: only, model: model || config.ai.gemini.model, summary, results };
const out = `${dir}reports/${report.at.replace(/[:.]/g, '-')}.json`;
writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`);
console.log(`\n${summary.passed}/${summary.total} passed (${Math.round(summary.rate * 100)}%)${summary.previousRate != null ? `, previous ${Math.round(summary.previousRate * 100)}%` : ''}`);
if (summary.newlyFailing.length) console.log(`Newly failing: ${summary.newlyFailing.join(', ')}`);
console.log(`Report: ${out}`);
if (summary.drop) { console.error('QUALITY DROP: more than 5 points below the previous run.'); process.exit(1); }
