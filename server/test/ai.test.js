import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer } from './helpers.js';
import { fakeGemini, replyEvents, sseResponse, jsonResponse } from './fakeGemini.js';
import { __setGeminiFetch } from '../src/ai/gemini.js';
import { __resetQuota } from '../src/services/quota.service.js';
import { ModelUsage } from '../src/models/index.js';
import { config } from '../src/config.js';
import { Memory, Persona, User, Usage } from '../src/models/index.js';

let t;
before(async () => { t = await startTestServer(); });
after(() => t.stop());
afterEach(async () => {
  __setGeminiFetch(null, null);
  await __resetQuota();
});

const noSleep = async () => {};
const use = (handler) => {
  const fake = fakeGemini(handler);
  __setGeminiFetch(fake.fn, noSleep);
  return fake;
};

let seq = 0;
const signUp = async (name = 'Asha Roy') => {
  const res = await t.api('POST', '/api/auth/register', { body: { name, email: `ai${++seq}@example.com`, password: 'correct horse 1' } });
  assert.equal(res.status, 201);
  return res.body;
};
const ask = (token, body) => t.api('POST', '/api/ai/ask', { token, body: typeof body === 'string' ? { question: body } : body });

test('status says which provider and models are used, never the key', async () => {
  const { token } = await signUp();
  const res = await t.api('GET', '/api/ai/status', { token });
  assert.equal(res.status, 200);
  assert.equal(res.body.provider, 'gemini');
  assert.equal(res.body.configured, true);
  assert.deepEqual(res.body.models, { chat: config.ai.gemini.model, fast: config.ai.gemini.fastModel, fallbacks: config.ai.gemini.fallbackModels });
  assert.ok(!JSON.stringify(res.body).includes('test-gemini-key'));
  assert.equal((await t.api('GET', '/api/ai/status')).status, 401);
});

test('ask streams from Gemini, sends the right request and records usage', async () => {
  const { token, user } = await signUp();
  const fake = use(() => sseResponse(replyEvents('A heap is a tree where each parent is smaller than its children.')));
  const res = await ask(token, 'What is a min-heap?');
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.answer, 'A heap is a tree where each parent is smaller than its children.');
  assert.equal(res.body.fromCache, false);
  assert.equal(res.body.provider, 'gemini');
  assert.equal(res.body.model, config.ai.gemini.model);
  assert.deepEqual(res.body.tokens, { input: 12, output: 30 });
  assert.equal(res.body.usage.used, 1);
  assert.equal(res.body.usage.remaining, 999);

  assert.equal(fake.calls.length, 1);
  const call = fake.calls[0];
  assert.equal(call.url, 'https://generativelanguage.googleapis.com/v1beta/interactions');
  assert.ok(!call.url.includes('key='), 'the key must not travel in the URL');
  assert.equal(call.headers['x-goog-api-key'], 'test-gemini-key');
  assert.equal(call.body.model, config.ai.gemini.model);
  assert.equal(call.body.stream, true);
  assert.equal(call.body.store, false);
  assert.deepEqual(call.body.input, [{ type: 'user_input', content: [{ type: 'text', text: 'What is a min-heap?' }] }]);
  assert.equal(call.body.generation_config.thinking_level, config.ai.gemini.thinkingLevel);
  assert.match(call.body.system_instruction, /You are Lumen/);
  assert.match(call.body.system_instruction, /talking with Asha Roy/);
  assert.match(call.body.system_instruction, /same language and script the user writes in/);

  const row = await Usage.findOne({ user: user.id });
  assert.equal(row.messages, 1);
  assert.equal(row.inputTokens, 12);
  assert.equal(row.outputTokens, 30);
});

test('Bengali text split across network chunks arrives intact', async () => {
  const { token } = await signUp();
  const bengali = 'হিপ হলো একটি গাছের মতো ডেটা স্ট্রাকচার। 🌳';
  use(() => sseResponse(replyEvents(bengali, { pieces: 5 }), { chunkSize: 5 }));
  const res = await ask(token, 'হিপ কী?');
  assert.equal(res.status, 200);
  assert.equal(res.body.answer, bengali);
});

test('the bot name and a fixed reply language from settings reach the prompt', async () => {
  const { token } = await signUp();
  await t.api('PATCH', '/api/me/settings', { token, body: { botName: 'Mira', language: 'hinglish' } });
  const fake = use(() => sseResponse(replyEvents('Haan bilkul!')));
  await ask(token, 'Hello');
  assert.match(fake.calls[0].body.system_instruction, /You are Mira/);
  assert.match(fake.calls[0].body.system_instruction, /Always reply in Hinglish/);
});

test('a repeated question is answered from the cache and does not use up the daily allowance', async () => {
  const { token, user } = await signUp();
  const fake = use(() => sseResponse(replyEvents('Paris.')));
  const first = await ask(token, 'What is the capital of France?');
  const again = await ask(token, '  what is the capital of   FRANCE ');
  assert.equal(first.body.fromCache, false);
  assert.equal(again.status, 200);
  assert.equal(again.body.fromCache, true);
  assert.equal(again.body.answer, 'Paris.');
  assert.equal(fake.calls.length, 1);
  const row = await Usage.findOne({ user: user.id });
  assert.equal(row.messages, 1);
  assert.equal(row.cacheHits, 1);

  // Someone else asking the same thing gets their own answer (it may use their name).
  const other = await signUp('Ravi');
  const theirs = await ask(other.token, 'What is the capital of France?');
  assert.equal(theirs.body.fromCache, false);
  assert.equal(fake.calls.length, 2);
});

test('persona instructions and tone are used; someone else\'s persona is refused', async () => {
  const { token, user } = await signUp();
  const other = await signUp('Ravi');
  const mine = await Persona.create({ owner: user.id, name: 'Exam coach', tone: 'encouraging', description: 'Helps me revise', instructions: 'Always end with one practice question.' });
  const theirs = await Persona.create({ owner: other.user.id, name: 'Secret' });
  const fake = use(() => sseResponse(replyEvents('Recursion is...')));
  const res = await ask(token, { question: 'Explain recursion', personaId: String(mine._id) });
  assert.equal(res.status, 200);
  const system = fake.calls[0].body.system_instruction;
  assert.match(system, /persona "Exam coach": Helps me revise/);
  assert.match(system, /encouraging and patient/);
  assert.match(system, /Always end with one practice question/);

  const refused = await ask(token, { question: 'Hi', personaId: String(theirs._id) });
  assert.equal(refused.status, 404);
  assert.equal(refused.body.error.code, 'unknown_persona');
});

test('memories are used (and switch caching off); turning memory off leaves them out', async () => {
  const { token, user } = await signUp();
  await Memory.create({ user: user.id, text: 'I am vegetarian' });
  const fake = use(() => sseResponse(replyEvents('Try paneer tikka.')));
  await ask(token, 'Suggest a dinner');
  await ask(token, 'Suggest a dinner');
  assert.equal(fake.calls.length, 2, 'answers that use memories are not cached');
  assert.match(fake.calls[0].body.system_instruction, /- I am vegetarian/);

  await t.api('PATCH', '/api/me/settings', { token, body: { memoryEnabled: false } });
  await ask(token, 'Suggest a lunch');
  assert.doesNotMatch(fake.calls[2].body.system_instruction, /vegetarian/);
});

test('a busy Gemini (429) is retried, then succeeds', async () => {
  const { token } = await signUp();
  const fake = use((_call, n) => (n < 3
    ? jsonResponse(429, { error: { message: 'Resource exhausted' } }, { 'retry-after': '1' })
    : sseResponse(replyEvents('Finally!'))));
  const res = await ask(token, 'Are you there?');
  assert.equal(res.status, 200);
  assert.equal(res.body.answer, 'Finally!');
  assert.equal(fake.calls.length, 3);
});

const busy = () => jsonResponse(503, { error: { message: 'high demand', code: 'service_unavailable' } });
const [FALLBACK_1, FALLBACK_2] = config.ai.gemini.fallbackModels;
const tries = (model) => Array(1 + config.ai.retries).fill(model);

test('when the main model stays busy, the first fallback model answers', async () => {
  const { token } = await signUp();
  const fake = use((call) => (call.body.model === config.ai.gemini.model ? busy() : sseResponse(replyEvents('Answered by the fallback.'))));
  const res = await ask(token, 'Busy day?');
  assert.equal(res.status, 200);
  assert.equal(res.body.answer, 'Answered by the fallback.');
  assert.equal(res.body.model, FALLBACK_1);
  assert.deepEqual(fake.calls.map((c) => c.body.model), [...tries(config.ai.gemini.model), FALLBACK_1]);
});

test('fallbacks are tried in order until one answers', async () => {
  const { token } = await signUp();
  assert.ok(FALLBACK_2, 'the default list has two fallback models');
  const fake = use((call) => (call.body.model === FALLBACK_2 ? sseResponse(replyEvents('Third time lucky.')) : busy()));
  const res = await ask(token, 'Is anyone free?');
  assert.equal(res.status, 200);
  assert.equal(res.body.model, FALLBACK_2);
  assert.deepEqual(fake.calls.map((c) => c.body.model), [...tries(config.ai.gemini.model), ...tries(FALLBACK_1), FALLBACK_2]);
});

test('when every model stays busy the person gets a clear 429 and the message is not counted', async () => {
  const { token, user } = await signUp();
  const fake = use(() => jsonResponse(429, { error: { message: 'Resource exhausted' } }));
  const res = await ask(token, 'Hello?');
  assert.equal(res.status, 429);
  assert.equal(res.body.error.code, 'ai_rate_limited');
  // Every model in the list, each with its retries.
  assert.equal(fake.calls.length, (1 + config.ai.gemini.fallbackModels.length) * (1 + config.ai.retries));
  const row = await Usage.findOne({ user: user.id });
  assert.equal(row.messages, 0);
  assert.equal(row.failures, 1);
});

test('a used-up daily quota moves straight to the next model and says when it resets', async () => {
  const { token } = await signUp();
  const quota = () => jsonResponse(429, { error: { message: 'Rate limit exceeded for model x (limit: 20 requests per day on Free Tier). Please retry in 15h10m.' } });
  let fake = use((call) => (call.body.model === config.ai.gemini.model ? quota() : sseResponse(replyEvents('Fallback here.'))));
  const ok = await ask(token, 'Quota check');
  assert.equal(ok.status, 200);
  // No pointless retry on the exhausted model.
  assert.deepEqual(fake.calls.map((c) => c.body.model), [config.ai.gemini.model, config.ai.gemini.fallbackModels[0]]);

  // Lumen now remembers the main model is used up: the next question skips it without a request.
  fake = use(() => quota());
  const res = await ask(token, 'Quota check again');
  assert.equal(res.status, 429);
  assert.equal(res.body.error.code, 'ai_quota_exhausted');
  assert.match(res.body.error.message, /resets around 1:30 PM IST/);
  assert.deepEqual(fake.calls.map((c) => c.body.model), config.ai.gemini.fallbackModels);

  // Every model is now used up: the answer is immediate, with no request to Google at all.
  fake = use(() => sseResponse(replyEvents('should not be asked')));
  const none = await ask(token, 'Anything left?');
  assert.equal(none.body.error.code, 'ai_quota_exhausted');
  assert.equal(fake.calls.length, 0);

  // Counted per model per day (saved, so a restart remembers), and shown to admins only.
  const rows = await ModelUsage.find({}).lean();
  assert.equal(rows.find((r) => r.model === config.ai.gemini.model).requests, 1);
  assert.ok(rows.every((r) => r.exhaustedAt));
  const plain = await t.api('GET', '/api/ai/status', { token });
  assert.equal(plain.body.quota, undefined);
  const admin = await t.api('POST', '/api/auth/register', { body: { name: 'Boss', email: 'boss2@example.com', password: 'correct horse 1' } });
  await User.updateOne({ email: 'boss2@example.com' }, { role: 'admin' });
  const status = await t.api('GET', '/api/ai/status', { token: admin.body.token });
  assert.match(status.body.quota.day, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(Date.parse(status.body.quota.resetsAt) > Date.now());
  const main = status.body.quota.models.find((m) => m.model === config.ai.gemini.model);
  assert.deepEqual(main, { model: config.ai.gemini.model, requests: 1, exhausted: true });
});

test('a rejected key is reported without retrying and without leaking the key', async () => {
  const { token } = await signUp();
  const fake = use(() => jsonResponse(403, { error: { message: 'API key not valid. Please pass a valid API key.' } }));
  const res = await ask(token, 'Hello');
  assert.equal(res.status, 502);
  assert.equal(res.body.error.code, 'ai_bad_key');
  assert.ok(!JSON.stringify(res.body).includes('test-gemini-key'));
  assert.equal(fake.calls.length, 1);
});

test('an unknown model gives a clear message', async () => {
  const { token } = await signUp();
  use(() => jsonResponse(404, { error: { message: 'models/x is not found' } }));
  const res = await ask(token, 'Hello');
  assert.equal(res.status, 502);
  assert.equal(res.body.error.code, 'ai_model_unavailable');
  assert.match(res.body.error.message, new RegExp(config.ai.gemini.model));
});

test('an error after part of the answer is not retried (it would repeat text)', async () => {
  const { token } = await signUp();
  const fake = use(() => sseResponse([
    ['step.delta', { index: 0, delta: { type: 'text', text: 'Half an ans' }, event_type: 'step.delta' }],
    ['error', { error: { message: 'Backend error', code: 'internal' }, event_type: 'error' }],
  ]));
  const res = await ask(token, 'Tell me a story');
  assert.equal(res.status, 503);
  assert.equal(res.body.error.code, 'ai_unavailable');
  assert.equal(fake.calls.length, 1);
});

test('an empty answer is retried, then reported', async () => {
  const { token } = await signUp();
  const fake = use(() => sseResponse(replyEvents('').filter(([e]) => e !== 'step.delta')));
  const res = await ask(token, 'Say nothing');
  assert.equal(res.status, 502);
  assert.equal(res.body.error.code, 'ai_empty');
  assert.equal(fake.calls.length, 1 + config.ai.retries);
});

test('a Gemini that never answers times out with 504', async () => {
  const { token, user } = await signUp();
  const saved = config.ai.firstResponseTimeoutMs;
  config.ai.firstResponseTimeoutMs = 50;
  try {
    const fake = use((call) => new Promise((_resolve, reject) => {
      call.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
    }));
    const res = await ask(token, 'Hello?');
    assert.equal(res.status, 504);
    assert.equal(res.body.error.code, 'ai_timeout');
    // Not retried on the same model; each fallback model gets one go.
    assert.deepEqual(fake.calls.map((c) => c.body.model), [config.ai.gemini.model, ...config.ai.gemini.fallbackModels]);
    assert.equal((await Usage.findOne({ user: user.id })).failures, 1);
  } finally {
    config.ai.firstResponseTimeoutMs = saved;
  }
});

// A stream that opens (and may send some events) then goes silent until it is aborted.
const stalled = (call, events = []) => {
  const encoder = new TextEncoder();
  return new Response(new ReadableStream({
    start(controller) {
      for (const [event, data] of events) controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      call.signal.addEventListener('abort', () => controller.error(new DOMException('aborted', 'AbortError')));
    },
  }), { status: 200, headers: { 'content-type': 'text/event-stream' } });
};

test('a model that opens the stream but never writes is replaced by the fallback', async () => {
  const { token } = await signUp();
  const saved = config.ai.firstTextTimeoutMs;
  config.ai.firstTextTimeoutMs = 50;
  try {
    const fake = use((call) => (call.body.model === config.ai.gemini.model
      ? stalled(call, [['interaction.created', { interaction: { status: 'in_progress' } }]])
      : sseResponse(replyEvents('The fallback answered.'))));
    const res = await ask(token, 'Anyone there?');
    assert.equal(res.status, 200);
    assert.equal(res.body.answer, 'The fallback answered.');
    assert.equal(res.body.model, FALLBACK_1);
    assert.equal(fake.calls.length, 2);
  } finally {
    config.ai.firstTextTimeoutMs = saved;
  }
});

test('a YouTube video gets longer to start answering than a plain question', async () => {
  const { gemini } = await import('../src/ai/gemini.js');
  const { slowSseResponse } = await import('./fakeGemini.js');
  const saved = { text: config.ai.firstTextTimeoutMs, video: config.ai.videoFirstTextTimeoutMs };
  config.ai.firstTextTimeoutMs = 40;
  config.ai.videoFirstTextTimeoutMs = 3000;
  try {
    // The first words come about 200 ms after the stream opens (Gemini watching the video).
    use((call) => slowSseResponse(replyEvents('Three points about the video.'), call.signal, 70));
    const video = { type: 'video', uri: 'https://www.youtube.com/watch?v=jWrYhwByp2g' };
    const r = await gemini.streamChat({ turns: [{ role: 'user', text: 'Summarise this', media: [video] }] });
    assert.equal(r.text, 'Three points about the video.');

    // The same slow start without a video still times out, so a stuck model hands over quickly.
    await assert.rejects(gemini.streamChat({ turns: [{ role: 'user', text: 'Summarise this' }] }), { code: 'ai_timeout' });
  } finally {
    config.ai.firstTextTimeoutMs = saved.text;
    config.ai.videoFirstTextTimeoutMs = saved.video;
  }
});

test('a model that goes silent mid-answer keeps what it wrote and is not replaced', async () => {
  const { token } = await signUp();
  const saved = config.ai.idleTimeoutMs;
  config.ai.idleTimeoutMs = 50;
  try {
    const fake = use((call) => stalled(call, [['step.delta', { delta: { type: 'text', text: 'Half an ' } }]]));
    const res = await ask(token, 'Tell me everything');
    assert.equal(res.status, 504);
    assert.equal(res.body.error.code, 'ai_timeout');
    assert.match(res.body.error.message, /part-way/);
    assert.equal(fake.calls.length, 1);
  } finally {
    config.ai.idleTimeoutMs = saved;
  }
});

test('without a key the AI honestly says it is not set up', async () => {
  const { token } = await signUp();
  const saved = config.ai.gemini.apiKey;
  config.ai.gemini.apiKey = '';
  try {
    const status = await t.api('GET', '/api/ai/status', { token });
    assert.equal(status.body.configured, false);
    const res = await ask(token, 'Hello');
    assert.equal(res.status, 503);
    assert.equal(res.body.error.code, 'ai_not_configured');
  } finally {
    config.ai.gemini.apiKey = saved;
  }
});

test('the daily limit holds even when many messages are sent at once', async () => {
  const { token, user } = await signUp();
  await User.updateOne({ _id: user.id }, { $set: { dailyMessageLimit: 2 } });
  use(() => sseResponse(replyEvents('ok')));
  const results = await Promise.all([1, 2, 3, 4, 5].map((n) => ask(token, `Question number ${n}`)));
  const statuses = results.map((r) => r.status).sort();
  assert.deepEqual(statuses, [200, 200, 429, 429, 429]);
  const blocked = results.find((r) => r.status === 429);
  assert.equal(blocked.body.error.code, 'daily_limit_reached');
  assert.equal(blocked.body.error.details.limit, 2);
  assert.ok(Date.parse(blocked.body.error.details.resetsAt) > Date.now());

  const meter = await t.api('GET', '/api/ai/usage', { token });
  assert.equal(meter.body.usage.used, 2);
  assert.equal(meter.body.usage.limit, 2);
  assert.equal(meter.body.usage.remaining, 0);
});

test('admins have no daily limit unless one is set on their account', async () => {
  const res = await t.api('POST', '/api/auth/register', { body: { name: 'Boss', email: 'boss@example.com', password: 'correct horse 1' } });
  use(() => sseResponse(replyEvents('ok')));
  const meter = await t.api('GET', '/api/ai/usage', { token: res.body.token });
  assert.equal(meter.body.usage.limit, null);
  assert.equal(meter.body.usage.remaining, null);
  assert.equal((await ask(res.body.token, 'Hi')).status, 200);
});

test('questions are validated', async () => {
  const { token } = await signUp();
  for (const body of [{}, { question: '   ' }, { question: 'x'.repeat(8001) }, { question: 'hi', personaId: 'nope' }]) {
    const res = await t.api('POST', '/api/ai/ask', { token, body });
    assert.equal(res.status, 400, JSON.stringify(body).slice(0, 60));
  }
});
