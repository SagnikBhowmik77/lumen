// Phase O: A/B tests of prompts and personas, judged by the 👍 rate of the replies.
// Each person always lands in the same variant (a hash of experiment + person). The variant's
// instruction is added to the system prompt of their replies; the reply remembers which variant
// it was (Message.experiment) and its "Why did it say that?" notes say a test was running.
// While a test runs, its replies skip the answer caches (otherwise variants would mix).
// One running test per scope: chats without a persona, or chats using a persona of a given name.
import crypto from 'node:crypto';
import { HttpError } from '../errors.js';
import { Experiment, Feedback, Message } from '../models/index.js';

const CACHE_MS = 5000;
let cache = { at: 0, list: [] };
const running = async () => {
  if (Date.now() - cache.at > CACHE_MS) cache = { at: Date.now(), list: await Experiment.find({ status: 'running' }).lean() };
  return cache.list;
};
export function __resetExperiments() { cache = { at: 0, list: [] }; }

export const variantIndex = (experimentId, userId, n) => parseInt(crypto.createHash('sha256').update(`${experimentId}:${userId}`).digest('hex').slice(0, 8), 16) % n;

// The test (and variant) that applies to this person's reply in this chat, or null.
// Not in rooms (several people), chat modes, temporary chats or side threads.
export async function experimentFor(user, chat) {
  if (chat.room?.enabled || chat.mode?.id || chat.temporary || chat.threadOf?.chat) return null;
  const personaName = chat.persona?.name ? String(chat.persona.name).toLowerCase() : '';
  const exp = (await running()).find((e) => e.personaName.toLowerCase() === personaName);
  if (!exp) return null;
  const v = exp.variants[variantIndex(exp._id, user._id, exp.variants.length)];
  return { id: exp._id, name: exp.name, variant: v.key, instruction: v.instruction };
}

const serialize = (e) => ({
  id: String(e._id), name: e.name, personaName: e.personaName, variants: e.variants.map(({ key, label, instruction }) => ({ key, label, instruction })),
  status: e.status, startedAt: e.startedAt, stoppedAt: e.stoppedAt,
});

export async function createExperiment(admin, { name, personaName = '', variants }) {
  const same = new RegExp(`^${personaName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
  if (await Experiment.exists({ status: 'running', personaName: same })) {
    throw new HttpError(409, 'test_running', personaName ? `A test for the persona "${personaName}" is already running` : 'A test for chats without a persona is already running');
  }
  const keyed = variants.map((v, i) => ({ key: ['A', 'B', 'C'][i], label: v.label, instruction: v.instruction ?? '' }));
  const e = await Experiment.create({ name, personaName, variants: keyed, createdBy: admin._id });
  __resetExperiments();
  return serialize(e);
}

export async function stopExperiment(id) {
  const e = await Experiment.findOneAndUpdate({ _id: id, status: 'running' }, { $set: { status: 'stopped', stoppedAt: new Date() } }, { returnDocument: 'after' });
  if (!e) throw new HttpError(404, 'test_not_found', 'No running test with that id');
  __resetExperiments();
  return serialize(e);
}

// Two-proportion z-test between two 👍 rates.
function zScore(a, b) {
  if (!a.rated || !b.rated) return null;
  const p = (a.up + b.up) / (a.rated + b.rated);
  const se = Math.sqrt(p * (1 - p) * (1 / a.rated + 1 / b.rated));
  return se ? (a.up / a.rated - b.up / b.rated) / se : null;
}

export async function experimentResults(id) {
  const e = await Experiment.findById(id).lean();
  if (!e) throw new HttpError(404, 'test_not_found', 'No test with that id');
  const replies = await Message.find({ 'experiment.id': e._id, role: 'assistant' }, { 'experiment.variant': 1 }).lean();
  const variantOf = new Map(replies.map((r) => [String(r._id), r.experiment.variant]));
  const ratings = await Feedback.find({ message: { $in: replies.map((r) => r._id) } }, { message: 1, rating: 1 }).lean();
  const stats = new Map(e.variants.map((v) => [v.key, { key: v.key, label: v.label, replies: 0, up: 0, down: 0, rated: 0 }]));
  for (const r of replies) { const s = stats.get(r.experiment.variant); if (s) s.replies++; }
  for (const f of ratings) {
    const s = stats.get(variantOf.get(String(f.message)));
    if (!s) continue;
    s[f.rating === 'up' ? 'up' : 'down']++;
    s.rated++;
  }
  const list = [...stats.values()].map((s) => ({ ...s, upRate: s.rated ? Math.round((s.up / s.rated) * 1000) / 1000 : null }));
  // Verdict: the best 👍 rate vs each other variant; 95% confidence and 10+ ratings each.
  let verdict = { state: 'collecting', text: 'Not enough ratings yet (10+ per variant needed).' };
  if (list.every((s) => s.rated >= 10)) {
    const ranked = [...list].sort((a, b) => b.upRate - a.upRate);
    const best = ranked[0];
    const zs = ranked.slice(1).map((o) => zScore(best, o));
    verdict = zs.every((z) => z !== null && z >= 1.96)
      ? { state: 'winner', winner: best.key, text: `${best.key} (${best.label}) has a clearly higher 👍 rate (95% confidence).` }
      : { state: 'no_difference', text: 'No clear difference between the variants yet.' };
  }
  return { experiment: serialize(e), variants: list, verdict };
}

export async function listExperiments() {
  return (await Experiment.find({}).sort({ createdAt: -1 }).limit(30).lean()).map(serialize);
}
