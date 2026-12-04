// Google Gemini through the Interactions API (aistudio.google.com/docs), streamed as SSE.
// Stateless: every call sends the whole (windowed) conversation and asks Google not to store it.
import { config } from '../config.js';
import { AiError } from './errors.js';
import { readSse } from './sse.js';
import { isExhausted, noteExhausted, noteRequest } from '../services/quota.service.js';
import { ownKeyFor } from '../services/aiKey.service.js';

const realFetch = (...args) => fetch(...args);
const realSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let fetchImpl = realFetch;
let sleep = realSleep;

// Tests swap in a fake Gemini (no network) and an instant sleep.
export function __setGeminiFetch(fn, sleeper) {
  fetchImpl = fn ?? realFetch;
  sleep = sleeper ?? realSleep;
}

const BACKOFF_MS = [1000, 3000, 6000];

// A turn may carry media for the model to look at: images ({ type: 'image', data, mime_type }) and
// YouTube videos ({ type: 'video', uri }). They go before the text, as in Google's examples.
const toSteps = (turns) => turns.map((t) => ({
  type: t.role === 'assistant' ? 'model_output' : 'user_input',
  content: [...(t.role === 'user' ? t.media ?? [] : []), { type: 'text', text: t.text }],
}));

export const gemini = {
  name: 'gemini',
  configured: () => Boolean(config.ai.gemini.apiKey),
  models: () => ({ chat: config.ai.gemini.model, fast: config.ai.gemini.fastModel, fallbacks: [...config.ai.gemini.fallbackModels] }),

  // turns: [{ role: 'user' | 'assistant', text }], oldest first, ending with the user's message.
  // onText(piece) is called as text arrives. Resolves { text, provider, model, usage, truncated, latencyMs }.
  // Throws AiError; a Stop (signal aborted) throws ai_stopped with the partial text.
  // options.user: whose request it is; their own Gemini key (if they added one) is used instead
  // of the app's, and the app's shared quota tracking leaves it alone.
  async streamChat(options) {
    const g = config.ai.gemini;
    const own = options.user ? await ownKeyFor(options.user) : null;
    const apiKey = own ?? g.apiKey;
    if (!apiKey) throw new AiError('ai_not_configured');
    const shared = !own;
    options = { ...options, apiKey, shared };
    // options.model asks for one model first (e.g. a different model to fact-check a reply).
    const first = options.model || (options.fast ? g.fastModel : g.model);
    // Models whose daily quota is already used up are skipped until Google's reset.
    const models = [];
    for (const m of [first, ...g.fallbackModels.filter((x) => x !== first)]) {
      if (!shared || !(await isExhausted(m))) models.push(m);
    }
    if (!models.length) throw new AiError('ai_quota_exhausted', { detail: 'every model has used up its daily quota' });
    let firstError = null;
    for (const [i, model] of models.entries()) {
      try {
        if (i > 0) console.warn(`AI ${firstError.code} on ${models[i - 1]}; trying ${model}`);
        return await streamWithRetries(model, options);
      } catch (err) {
        firstError ??= err;
        if (err.code === 'ai_quota_exhausted' && shared) await noteExhausted(model);
        // Busy, gone or silent before writing anything: the next model in the list may answer.
        // Half an answer or a Stop ends it there (switching would repeat or ignore the person).
        // A refused web search is about the tool, not the model: the caller falls back.
        if (err.code === 'ai_search_unavailable') throw err;
        const switchable = err instanceof AiError && !err.partialText && !options.signal?.aborted
          && ['ai_unavailable', 'ai_rate_limited', 'ai_quota_exhausted', 'ai_model_unavailable', 'ai_timeout'].includes(err.code);
        if (!switchable) throw i > 0 && !(err.partialText || err.code === 'ai_stopped') ? firstError : err;
      }
    }
    // Every model failed: the first model's problem is the one someone needs to fix.
    throw firstError;
  },
};

// Embeddings (chat with your PDF): one vector per text, in batches of up to 100 per request.
// Task wording goes in the text itself (gemini-embedding-2 has no task_type field).
const EMBED_BATCH = 100;

export async function embedTexts(texts, { signal } = {}) {
  const g = config.ai.gemini;
  if (!g.apiKey) throw new AiError('ai_not_configured');
  if (await isExhausted(g.embedModel)) throw new AiError('ai_quota_exhausted', { detail: `${g.embedModel} used up today` });
  const vectors = [];
  for (let start = 0; start < texts.length; start += EMBED_BATCH) {
    const batch = texts.slice(start, start + EMBED_BATCH);
    const body = {
      requests: batch.map((text) => ({
        model: `models/${g.embedModel}`, content: { parts: [{ text }] }, output_dimensionality: g.embedDimensions,
      })),
    };
    for (let attempt = 0; ; attempt++) {
      try {
        vectors.push(...await embedOnce(g, body, batch.length, signal));
        break;
      } catch (err) {
        if (err.code === 'ai_quota_exhausted') await noteExhausted(g.embedModel);
        if (!(err instanceof AiError && err.retryable) || attempt >= config.ai.retries + 1 || signal?.aborted) throw err;
        await sleep(err.retryAfterMs ?? BACKOFF_MS[attempt] ?? 6000);
      }
    }
  }
  return vectors;
}

async function embedOnce(g, body, expected, signal) {
  let res;
  await noteRequest(g.embedModel);
  try {
    res = await fetchImpl(`${g.baseUrl}/v1beta/models/${g.embedModel}:batchEmbedContents`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': g.apiKey },
      body: JSON.stringify(body),
      signal: signal ?? AbortSignal.timeout(config.ai.timeoutMs),
    });
  } catch (err) {
    throw new AiError('ai_unavailable', { retryable: true, detail: err.message });
  }
  if (!res.ok) throw await httpError(res, g.embedModel);
  const data = await res.json();
  const vectors = (data.embeddings ?? []).map((e) => e.values);
  if (vectors.length !== expected || vectors.some((v) => !Array.isArray(v) || !v.length)) {
    throw new AiError('ai_failed', { detail: `expected ${expected} embeddings, got ${vectors.length}` });
  }
  return vectors;
}

async function streamWithRetries(model, { system, turns, fast = false, maxOutputTokens, signal, onText, apiKey, shared = true, tools }) {
  const g = config.ai.gemini;
  const body = {
    model,
    input: toSteps(turns),
    generation_config: {
      max_output_tokens: maxOutputTokens ?? config.ai.maxOutputTokens,
      thinking_level: fast ? g.fastThinkingLevel : g.thinkingLevel,
    },
    stream: true,
    store: false,
  };
  if (system) body.system_instruction = system;
  // Tools: [{ type: 'google_search' }], [{ type: 'url_context' }].
  if (tools?.length) body.tools = tools;
  const started = Date.now();

  for (let attempt = 0; ; attempt++) {
    try {
      const result = await attemptOnce({ model, body, signal, onText, apiKey, shared });
      return { ...result, provider: 'gemini', model, latencyMs: Date.now() - started };
    } catch (err) {
      const again = err instanceof AiError && err.retryable && !err.partialText
        && attempt < config.ai.retries && !signal?.aborted;
      if (!again) throw err;
      await sleep(err.retryAfterMs ?? BACKOFF_MS[attempt] ?? 6000);
    }
  }
}

async function attemptOnce({ model, body, signal, onText, apiKey, shared }) {
  const g = config.ai.gemini;
  const ctrl = new AbortController();
  let reason = null; // why we aborted: 'stopped' | 'no-response' | 'no-text' | 'idle' | 'timeout'
  const abort = (why) => { reason ??= why; ctrl.abort(); };
  const onCallerAbort = () => abort('stopped');
  if (signal?.aborted) throw new AiError('ai_stopped');
  signal?.addEventListener('abort', onCallerAbort, { once: true });
  // A video in the request is watched before any words come, so it gets longer waits.
  const video = body.input?.some((step) => step.content?.some((c) => c.type === 'video'));
  const limits = {
    first: video ? Math.max(config.ai.firstResponseTimeoutMs, config.ai.videoFirstResponseTimeoutMs) : config.ai.firstResponseTimeoutMs,
    firstText: video ? Math.max(config.ai.firstTextTimeoutMs, config.ai.videoFirstTextTimeoutMs) : config.ai.firstTextTimeoutMs,
    total: video ? Math.max(config.ai.timeoutMs, config.ai.videoTimeoutMs) : config.ai.timeoutMs,
  };
  const firstTimer = setTimeout(() => abort('no-response'), limits.first);
  const totalTimer = setTimeout(() => abort('timeout'), limits.total);
  // Watches for a stream that is open but silent: first the wait for the first words, then the
  // gap between words. Keep-alive comments don't count; only text does.
  let textTimer = null;
  const watchText = (ms, why) => {
    clearTimeout(textTimer);
    textTimer = setTimeout(() => abort(why), ms);
  };

  let text = '';
  const fail = (code, extra = {}) => new AiError(code, { partialText: text, ...extra });
  try {
    let res;
    if (shared) await noteRequest(model);
    try {
      res = await fetchImpl(`${g.baseUrl}/v1beta/interactions`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-goog-api-key': apiKey,
          'api-revision': g.apiRevision,
        },
        body: JSON.stringify(body),
        signal: ctrl.signal,
      });
    } catch (err) {
      if (reason) throw abortError(reason, text);
      throw new AiError('ai_unavailable', { retryable: true, detail: err.message });
    }
    clearTimeout(firstTimer);
    if (!res.ok) throw await httpError(res, model, body.tools);
    watchText(limits.firstText, 'no-text');

    let usage = null;
    let status = null;
    // Where the answer came from: pages cited in the text, pages read, searches made.
    const sources = new Map();
    const addSource = (url, title, kind) => {
      if (typeof url !== 'string' || !/^https?:\/\//.test(url)) return;
      const old = sources.get(url);
      sources.set(url, { url, title: (title || old?.title || '').slice(0, 200), kind: old?.kind ?? kind });
    };
    const searchQueries = [];
    let searchSuggestions = '';
    try {
      for await (const { event, data } of readSse(res.body)) {
        if (data === '[DONE]') break;
        let payload;
        try { payload = JSON.parse(data); } catch { continue; }
        const type = event || payload.event_type;
        const delta = payload.delta;
        if (type === 'step.delta' && delta?.type === 'text' && delta.text) {
          watchText(config.ai.idleTimeoutMs, 'idle');
          text += delta.text;
          onText?.(delta.text);
        } else if (type === 'step.delta' && delta?.type === 'text_annotation_delta') {
          for (const a of delta.annotations ?? []) if (a.type === 'url_citation') addSource(a.url, a.title, 'cited');
        } else if (type === 'step.delta' && delta?.type === 'url_context_result') {
          for (const r of delta.result ?? []) if (!r.status || r.status === 'success') addSource(r.url, r.title, 'page');
        } else if (type === 'step.delta' && delta?.type === 'google_search_call') {
          searchQueries.push(...(delta.arguments?.queries ?? delta.queries ?? []).filter((q) => typeof q === 'string'));
        } else if (type === 'step.delta' && delta?.type === 'google_search_result') {
          for (const r of delta.result ?? []) {
            if (r?.url) addSource(r.url, r.title, 'search');
            if (typeof r?.search_suggestions === 'string') searchSuggestions = r.search_suggestions;
          }
          if (typeof delta.search_suggestions === 'string') searchSuggestions = delta.search_suggestions;
        } else if (type === 'interaction.completed') {
          usage = payload.interaction?.usage ?? null;
          status = payload.interaction?.status ?? 'completed';
        } else if (type === 'error') {
          throw streamError(payload.error, text);
        }
      }
    } catch (err) {
      if (err instanceof AiError) throw err;
      if (reason) throw abortError(reason, text);
      throw fail('ai_failed', { detail: err.message, retryable: !text });
    }
    if (reason) throw abortError(reason, text);
    if (status === 'failed' || status === 'cancelled') throw fail('ai_failed', { detail: `interaction ${status}` });
    if (!text.trim()) throw fail('ai_empty', { retryable: true });
    return {
      text,
      sources: [...sources.values()].slice(0, 20),
      searchQueries: [...new Set(searchQueries)].slice(0, 10),
      // Google asks apps to show these search suggestions with grounded answers.
      searchSuggestions: searchSuggestions.slice(0, 20_000),
      // 'incomplete' = the answer hit the output length limit.
      truncated: status === 'incomplete',
      usage: {
        input: usage?.total_input_tokens ?? 0,
        output: (usage?.total_output_tokens ?? 0) + (usage?.total_thought_tokens ?? 0),
      },
    };
  } finally {
    clearTimeout(firstTimer);
    clearTimeout(totalTimer);
    clearTimeout(textTimer);
    signal?.removeEventListener('abort', onCallerAbort);
  }
}

function abortError(reason, partialText) {
  if (reason === 'stopped') return new AiError('ai_stopped', { partialText });
  // Not retried on the same model (it would likely stall again); with nothing written yet the
  // fallback model takes over instead (see streamChat). With text, what arrived is kept.
  const message = partialText
    ? 'The AI stopped sending its answer part-way. What arrived so far is kept; regenerate for a full answer.'
    : undefined;
  return new AiError('ai_timeout', { partialText, message, detail: `aborted: ${reason}` });
}

export async function httpError(res, model, tools = []) {
  let detail = '';
  try {
    const body = await res.json();
    detail = body?.error?.message || JSON.stringify(body).slice(0, 300);
  } catch { /* not JSON */ }
  const retryAfter = Number(res.headers.get('retry-after'));
  const retryAfterMs = Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter, 20) * 1000 : null;
  switch (res.status) {
    case 401:
    case 403:
      if (tools.some((t) => t.type === 'google_search') && /search|ground|tool|permission/i.test(detail)) return new AiError('ai_search_unavailable', { detail });
      return new AiError('ai_bad_key', { detail });
    case 404:
      return new AiError('ai_model_unavailable', { message: `The AI model "${model}" is not available for this server's key`, detail });
    case 429:
      // Seen live on the free tier: any request with Google Search grounding is refused with
      // "exceeded your current quota", while the same model answers without it.
      if (tools.some((t) => t.type === 'google_search')) return new AiError('ai_search_unavailable', { detail });
      // A daily quota (seen live: "limit: 20 requests per day on Free Tier") is not worth retrying
      // on the same model; the next model in the list has its own quota.
      if (/per day|daily|quota/i.test(detail)) return new AiError('ai_quota_exhausted', { detail });
      return new AiError('ai_rate_limited', { retryable: true, retryAfterMs, detail });
    case 400:
      if (/api key/i.test(detail)) return new AiError('ai_bad_key', { detail });
      if (/safety|blocked|prohibited/i.test(detail)) return new AiError('ai_blocked', { detail });
      return new AiError('ai_failed', { detail });
    default:
      if (res.status >= 500) return new AiError('ai_unavailable', { retryable: true, retryAfterMs, detail });
      return new AiError('ai_failed', { detail });
  }
}

function streamError(error, partialText) {
  const code = String(error?.code ?? '').toLowerCase();
  const detail = error?.message ?? '';
  if (/timeout|deadline/.test(code)) return new AiError('ai_timeout', { partialText, detail });
  if (/resource_exhausted|rate|quota/.test(code)) return new AiError('ai_rate_limited', { partialText, retryable: !partialText, detail });
  if (/unavailable|overloaded|internal/.test(code)) return new AiError('ai_unavailable', { partialText, retryable: !partialText, detail });
  if (/safety|blocked/.test(code)) return new AiError('ai_blocked', { partialText, detail });
  return new AiError('ai_failed', { partialText, detail });
}

// Checks a key someone wants to use as their own: lists one model (free, no generation quota).
// Resolves true (works), or throws AiError ai_bad_key / ai_unavailable.
export async function checkApiKey(apiKey) {
  const g = config.ai.gemini;
  let res;
  try {
    res = await fetchImpl(`${g.baseUrl}/v1beta/models?pageSize=1`, { headers: { 'x-goog-api-key': apiKey }, signal: AbortSignal.timeout(10_000) });
  } catch {
    throw new AiError('ai_unavailable', { detail: 'key check: no response from Gemini' });
  }
  if (res.ok) return true;
  if ([400, 401, 403].includes(res.status)) throw new AiError('ai_bad_key', { message: 'Google did not accept that key. Copy it again from aistudio.google.com/apikey.' });
  throw new AiError('ai_unavailable', { detail: `key check: HTTP ${res.status}` });
}
