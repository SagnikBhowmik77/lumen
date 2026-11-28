// Phase R: agent mode for bigger tasks. The AI first writes a short plan (which tools, with what
// input), the steps run one by one with live progress, and then it writes the answer from what the
// steps found, citing them. Two AI requests in all, plus the tools; counted as one message of the
// daily limit. The person can stop it between steps.
// Tools: web search (Wikipedia), read a web page, today's news (Google News), my past chats, my
// knowledge base, a calculator (a small parser, never eval) and the person's own MCP tools.
import { HttpError } from '../errors.js';
import { getProvider } from '../ai/provider.js';
import { AgentRun, Conversation, KnowledgeItem, Message } from '../models/index.js';
import { firstJson } from './trust.service.js';
import { track } from './background.js';
import { reserveMessage, recordReply, releaseMessage } from './usage.service.js';
import { searchWikipedia } from './webSearch.service.js';
import { cosine, embedQuestion, readPage, searchPast } from './brain.service.js';
import { headlines, headlinesText } from './news.service.js';
import { agentTools, callTool } from './mcp.service.js';

const MAX_STEPS = 6;
const clip = (t, n) => { const s = String(t ?? ''); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };

// ---------------------------------------------------------------------------------------------
// Calculator: + - * / % ^, parentheses, sqrt sin cos tan log ln abs round floor ceil, pi, e.

export function calculate(expression) {
  const src = String(expression ?? '').replace(/×/g, '*').replace(/÷/g, '/').replace(/,/g, '');
  const tokens = src.match(/\d+(?:\.\d+)?(?:e[+-]?\d+)?|[a-z]+|\*\*|[-+*/%^()]/gi);
  if (!tokens || tokens.join('') !== src.replace(/\s+/g, '')) throw new Error('Only numbers, + - * / % ^ ( ) and sqrt, sin, cos, tan, log, ln, abs, round, floor, ceil, pi, e');
  let i = 0;
  const peek = () => tokens[i];
  const next = () => tokens[i++];
  const FN = { sqrt: Math.sqrt, sin: Math.sin, cos: Math.cos, tan: Math.tan, log: Math.log10, ln: Math.log, abs: Math.abs, round: Math.round, floor: Math.floor, ceil: Math.ceil };
  function primary() {
    const t = next();
    if (t === undefined) throw new Error('The expression ends too early');
    if (/^\d/.test(t)) return Number(t);
    if (t === '(') { const v = sum(); if (next() !== ')') throw new Error('A bracket is not closed'); return v; }
    if (t === '-') return -power();
    if (t === '+') return power();
    const name = t.toLowerCase();
    if (name === 'pi') return Math.PI;
    if (name === 'e') return Math.E;
    if (FN[name]) { if (next() !== '(') throw new Error(`${name} needs brackets`); const v = sum(); if (next() !== ')') throw new Error('A bracket is not closed'); return FN[name](v); }
    throw new Error(`Unknown word "${t}"`);
  }
  function power() { const b = primary(); if (peek() === '^' || peek() === '**') { next(); return b ** power(); } return b; }
  function product() { let v = power(); while (['*', '/', '%'].includes(peek())) { const op = next(); const r = power(); v = op === '*' ? v * r : op === '/' ? v / r : v % r; } return v; }
  function sum() { let v = product(); while (peek() === '+' || peek() === '-') { const op = next(); const r = product(); v = op === '+' ? v + r : v - r; } return v; }
  const v = sum();
  if (i < tokens.length) throw new Error(`Unexpected "${tokens[i]}"`);
  if (!Number.isFinite(v)) throw new Error('The result is not a finite number');
  return Math.round(v * 1e10) / 1e10;
}

// ---------------------------------------------------------------------------------------------
// Tools

const BUILT_IN = {
  web_search: { description: 'Search Wikipedia for facts. input: {"query": "..."}', run: async (user, { query }) => {
    const r = await searchWikipedia(String(query ?? ''), 'en', 3);
    return r.length ? r.map((x) => `${x.title} (${x.url}): ${clip(x.text, 700)}`).join('\n\n') : 'No results.';
  } },
  read_url: { description: 'Read a public web page. input: {"url": "https://..."}', run: async (user, { url }) => {
    const p = await readPage(String(url ?? ''));
    return `${p.title}\n${clip(p.text, 3500)}`;
  } },
  news: { description: "Today's headlines in India. input: {\"topic\": \"optional topic\", \"language\": \"en|bn|hi\"}", run: async (user, { topic = '', language = 'en' }) => {
    const h = await headlines({ topic: String(topic), language: ['en', 'bn', 'hi'].includes(language) ? language : 'en', limit: 10 });
    return h.length ? headlinesText(h) : 'No headlines found.';
  } },
  my_chats: { description: "Search the person's own past chats. input: {\"query\": \"...\"}", run: async (user, { query }) => {
    const r = await searchPast(user, { q: String(query ?? ''), limit: 5 });
    return r.length ? r.map((x) => `[${new Date(x.at).toISOString().slice(0, 10)}] Q: ${x.question}\nA: ${x.answer}`).join('\n\n') : 'Nothing found in past chats.';
  } },
  my_knowledge: { description: "Search the person's own knowledge base (notes, snippets, saved pages). input: {\"query\": \"...\"}", run: async (user, { query }) => {
    const items = await KnowledgeItem.find({ user: user._id, 'vector.0': { $exists: true } }, { title: 1, text: 1, pageText: 1, vector: 1 }).lean();
    if (!items.length) return 'The knowledge base is empty.';
    const v = await embedQuestion(String(query ?? ''));
    const top = items.map((k) => ({ k, s: cosine(v, k.vector) })).sort((a, b) => b.s - a.s).slice(0, 3).filter((x) => x.s >= 0.55);
    return top.length ? top.map(({ k }) => `${k.title}: ${clip([k.text, k.pageText].filter(Boolean).join(' '), 1200)}`).join('\n\n') : 'Nothing relevant in the knowledge base.';
  } },
  calculate: { description: 'Exact arithmetic. input: {"expression": "e.g. (1250*12)*1.18"}', run: async (user, { expression }) => `${expression} = ${calculate(expression)}` },
};

export async function availableTools(user) {
  const mcp = await agentTools(user);
  return [
    ...Object.entries(BUILT_IN).map(([id, t]) => ({ id, description: t.description, kind: 'built-in' })),
    ...mcp.map((t) => ({ id: t.id, description: `${t.server}: ${clip(t.description, 200)} input: ${clip(JSON.stringify(t.inputSchema?.properties ?? {}), 300)}`, kind: 'mcp' })),
  ];
}

async function runTool(user, tool, input) {
  if (BUILT_IN[tool]) return BUILT_IN[tool].run(user, input ?? {});
  const m = /^mcp\.([a-f\d]{24})\.(.+)$/.exec(tool);
  if (m) {
    const r = await callTool(user, m[1], m[2], input ?? {});
    return r.isError ? `The tool reported an error: ${r.text}` : r.text;
  }
  throw new Error(`Unknown tool "${tool}"`);
}

// ---------------------------------------------------------------------------------------------
// Runs

const serialize = (r) => ({
  id: String(r._id), goal: r.goal, status: r.status, answer: r.answer, error: r.error,
  steps: r.steps.map(({ title, tool, input, status, output, error }) => ({ title, tool, input, status, output, error })),
  chatId: r.chat ? String(r.chat) : null, createdAt: r.createdAt, updatedAt: r.updatedAt,
});

export async function startAgent(user, { goal }) {
  if (await AgentRun.exists({ user: user._id, status: { $in: ['planning', 'running', 'writing'] } })) throw new HttpError(409, 'agent_busy', 'An agent task is already running; wait for it or stop it');
  // Counts as one message (a plan and an answer: two AI requests).
  const { day } = await reserveMessage(user);
  const run = await AgentRun.create({ user: user._id, goal });
  track(execute(user, run._id, day), 'Agent run');
  return serialize(run);
}

async function execute(user, runId, day) {
  const provider = getProvider();
  // Never overwrites a Stop (pressed while planning or between steps).
  const save = (patch) => AgentRun.updateOne({ _id: runId, status: { $ne: 'stopped' } }, { $set: patch });
  const stopped = async () => (await AgentRun.findById(runId, { status: 1 }).lean())?.status === 'stopped';
  const usage = { input: 0, output: 0 };
  const add = (u) => { usage.input += u?.input ?? 0; usage.output += u?.output ?? 0; };
  try {
    const run = await AgentRun.findById(runId);
    const tools = await availableTools(user);
    // The fast model: seen live, the main model at full thinking took ~50 s on this prompt and
    // once stayed silent past the "no text yet" limit, failing as "not responding".
    const plan = await provider.streamChat({
      user, fast: true, maxOutputTokens: 1500,
      system: 'You plan research tasks for an assistant. Reply with one JSON object only.',
      turns: [{ role: 'user', text: `Today is ${new Date().toISOString().slice(0, 10)}. Make a short plan (1 to ${MAX_STEPS} steps) to do this task, using only these tools:\n${tools.map((t) => `- ${t.id}: ${t.description}`).join('\n')}\n\nReply as {"steps": [{"title": "what this step does", "tool": "tool id", "input": {...}}]}. Use as few steps as needed. Do not add a final "write the answer" step (that happens after).\n\nTASK: ${run.goal}` }],
    });
    add(plan.usage);
    const ids = new Set(tools.map((t) => t.id));
    const steps = (firstJson(plan.text)?.steps ?? []).filter((s) => ids.has(s?.tool)).slice(0, MAX_STEPS)
      .map((s) => ({ title: clip(s.title || s.tool, 200), tool: s.tool, input: s.input && typeof s.input === 'object' ? s.input : {}, status: 'waiting', output: '', error: '' }));
    // A Stop during planning keeps the plan visible, and nothing runs.
    if (await stopped()) { await AgentRun.updateOne({ _id: runId }, { $set: { steps } }); await releaseMessage(user, day); return; }
    await save({ status: 'running', steps });
    for (const [i, step] of steps.entries()) {
      if (await stopped()) { await releaseMessage(user, day); return; }
      await save({ [`steps.${i}.status`]: 'running' });
      try {
        steps[i] = { ...step, status: 'done', output: clip(await runTool(user, step.tool, step.input), 4000) };
      } catch (err) {
        steps[i] = { ...step, status: 'failed', error: clip(err.message, 300) };
      }
      await save({ [`steps.${i}`]: steps[i] });
    }
    if (await stopped()) { await releaseMessage(user, day); return; }
    await save({ status: 'writing' });
    const found = steps.map((s, i) => `[${i + 1}] ${s.title} (${s.tool})\n${s.status === 'done' ? s.output : `failed: ${s.error}`}`).join('\n\n');
    const final = await provider.streamChat({
      user, maxOutputTokens: 1800,
      system: 'You are Lumen. Write the final answer to the task using the step results. Cite steps as [1], [2] where you use them. If a step failed or found nothing, work around it and say what is missing. Use the language of the task. Markdown allowed.',
      turns: [{ role: 'user', text: `TASK: ${run.goal}\n\nSTEP RESULTS:\n${found || '(no steps were needed)'}` }],
    });
    add(final.usage);
    const r = await save({ status: 'done', answer: clip(final.text.trim(), 20_000) });
    if (r.modifiedCount) await recordReply(user, day, usage); else await releaseMessage(user, day);
  } catch (err) {
    await save({ status: 'failed', error: clip(err.message, 300) });
    await releaseMessage(user, day, { failed: true });
  }
}

export async function getRun(user, id) {
  const r = await AgentRun.findOne({ _id: id, user: user._id });
  if (!r) throw new HttpError(404, 'run_not_found', 'That agent task does not exist');
  return serialize(r);
}

export async function listRuns(user) {
  return (await AgentRun.find({ user: user._id }).sort({ createdAt: -1 }).limit(20)).map(serialize);
}

export async function stopRun(user, id) {
  const r = await AgentRun.findOneAndUpdate({ _id: id, user: user._id, status: { $in: ['planning', 'running', 'writing'] } }, { $set: { status: 'stopped' } }, { returnDocument: 'after' });
  if (!r) throw new HttpError(409, 'not_running', 'That task is not running');
  return serialize(r);
}

// Saves a finished task as a chat (the goal as the question, the answer and the steps as the reply).
export async function saveRunAsChat(user, id) {
  const r = await AgentRun.findOne({ _id: id, user: user._id, status: 'done' });
  if (!r) throw new HttpError(409, 'not_done', 'Only a finished task can be saved');
  if (r.chat) return { chatId: String(r.chat) };
  const chat = await Conversation.create({ owner: user._id, title: clip(`🤖 ${r.goal}`, 80), titleSource: 'user', lastMessageAt: new Date() });
  const q = await Message.create({ conversation: chat._id, role: 'user', author: user._id, content: r.goal });
  const steps = r.steps.map((s, i) => `${i + 1}. ${s.title} — ${s.status === 'done' ? 'done' : `failed (${s.error})`}`).join('\n');
  const a = await Message.create({ conversation: chat._id, parent: q._id, role: 'assistant', status: 'complete', content: `${r.answer}\n\n**Agent steps**\n${steps}` });
  await Conversation.updateOne({ _id: chat._id }, { $set: { activeLeaf: a._id }, $inc: { messageCount: 2 } });
  r.chat = chat._id;
  await r.save();
  return { chatId: String(chat._id) };
}

export async function removeAgentData(userId) {
  await AgentRun.deleteMany({ user: userId });
}
