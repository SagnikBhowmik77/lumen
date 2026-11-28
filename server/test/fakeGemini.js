// A fake Gemini Interactions API for tests: records every request and answers with SSE events
// shaped like the documented ones, split into small byte chunks to exercise the stream parser.
import { config } from '../src/config.js';

// After a reply, one request on the fast model fetches the extras (title, chips, memories) as a
// JSON object; tests tell it apart from chat replies.
const promptOf = (call) => call.body.input?.[0]?.content?.[0]?.text ?? '';
export function backgroundKind(call) {
  if (call.body.model !== config.ai.gemini.fastModel) return null;
  return /^Reply with one JSON object only, with these keys/.test(promptOf(call)) ? 'after' : null;
}
// Which extras that request asked for: e.g. ['title', 'suggestions'].
export const afterWants = (call) => (promptOf(call).match(/with these keys: ([a-z, ]+)\./)?.[1] ?? '').split(', ').filter(Boolean);
export const extrasResponse = ({ title = 'A Title', suggestions = ['One more', 'Another', 'Third'], memories = [] } = {}) =>
  sseResponse(replyEvents(JSON.stringify({ title, suggestions, memories })));

export function sseStream(events, { chunkSize = 7 } = {}) {
  const text = events
    .map(([event, data]) => `event: ${event}\ndata: ${typeof data === 'string' ? data : JSON.stringify(data)}\n\n`)
    .join('');
  const bytes = new TextEncoder().encode(text);
  return new ReadableStream({
    start(controller) {
      for (let i = 0; i < bytes.length; i += chunkSize) controller.enqueue(bytes.slice(i, i + chunkSize));
      controller.close();
    },
  });
}

// The events of one successful streamed reply.
export function replyEvents(text, { usage = { total_input_tokens: 12, total_output_tokens: 30, total_tokens: 42 }, status = 'completed', pieces = 3 } = {}) {
  const chars = [...text];
  const size = Math.max(1, Math.ceil(chars.length / pieces));
  const deltas = [];
  for (let i = 0; i < chars.length; i += size) {
    deltas.push(['step.delta', { index: 0, delta: { type: 'text', text: chars.slice(i, i + size).join('') }, event_type: 'step.delta' }]);
  }
  return [
    ['interaction.created', { interaction: { id: 'int_1', status: 'in_progress' }, event_type: 'interaction.created' }],
    ['step.start', { index: 0, step: { type: 'model_output' }, event_type: 'step.start' }],
    ...deltas,
    ['step.stop', { index: 0, event_type: 'step.stop' }],
    ['interaction.completed', { interaction: { id: 'int_1', status, usage }, event_type: 'interaction.completed' }],
    ['done', '[DONE]'],
  ];
}

// Embeddings: a word-count vector (64 slots) per text, normalised, so texts sharing words score
// high, like real embeddings do for related meaning. The task prefixes are ignored.
export const isEmbedCall = (call) => call.url.includes(':batchEmbedContents');
export function fakeEmbedding(text) {
  const body = String(text).replace(/^(title: .*? \| text: |task: [^|]*\| query: )/, '');
  const v = new Array(64).fill(0);
  for (const word of body.toLowerCase().match(/[a-z]{3,}/g) ?? []) {
    let h = 0;
    for (const ch of word) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    v[h % 64] += 1;
  }
  const n = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1;
  return v.map((x) => x / n);
}
export const embeddingResponse = (call) =>
  jsonResponse(200, { embeddings: call.body.requests.map((r) => ({ values: fakeEmbedding(r.content.parts[0].text) })) });

export const sseResponse = (events, options) =>
  new Response(sseStream(events, options), { status: 200, headers: { 'content-type': 'text/event-stream' } });

// Sends one event every delayMs and fails like a real fetch body when the request is aborted,
// so Stop can be tested mid-answer.
export function slowSseResponse(events, signal, delayMs = 30) {
  const encoder = new TextEncoder();
  let i = 0;
  const aborted = (controller) => {
    if (!signal?.aborted) return false;
    controller.error(new DOMException('The operation was aborted', 'AbortError'));
    return true;
  };
  const stream = new ReadableStream({
    async pull(controller) {
      if (aborted(controller)) return;
      if (i >= events.length) return controller.close();
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      if (aborted(controller)) return;
      const [event, data] = events[i++];
      controller.enqueue(encoder.encode(`event: ${event}\ndata: ${typeof data === 'string' ? data : JSON.stringify(data)}\n\n`));
    },
  });
  return new Response(stream, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

export const jsonResponse = (status, body, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

// handler(call, n) returns a Response (or a promise of one). n counts calls from 1.
export function fakeGemini(handler) {
  const calls = [];
  const fn = async (url, init) => {
    const call = { url, headers: init.headers, body: init.body ? JSON.parse(init.body) : {}, signal: init.signal };
    calls.push(call);
    return handler(call, calls.length);
  };
  return { fn, calls };
}
