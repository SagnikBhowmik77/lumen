import { HttpError } from '../errors.js';

// What can go wrong talking to the AI, in words a person can act on. Extends HttpError so a
// failed request answers with the right status and code without extra mapping.
const KINDS = {
  ai_not_configured: [503, 'The AI is not set up on this server yet'],
  ai_bad_key: [502, 'The AI service rejected this server\'s API key'],
  ai_model_unavailable: [502, 'The AI model this server uses is not available'],
  ai_rate_limited: [429, 'The AI is getting too many requests right now. Try again in a minute.'],
  // Free tier daily request quota (e.g. 20 a day per model): waiting a minute won't help.
  ai_quota_exhausted: [429, 'Today\'s free AI quota is used up. It resets around 1:30 PM IST (midnight US Pacific time).'],
  ai_unavailable: [503, 'The AI service is not responding right now. Try again shortly.'],
  ai_timeout: [504, 'The AI took too long to answer. Try again, or ask a shorter question.'],
  ai_blocked: [422, 'The AI declined to answer this. Try rephrasing your message.'],
  ai_empty: [502, 'The AI sent back an empty answer. Try again.'],
  ai_stopped: [499, 'Stopped'],
  // Google Search grounding refused for this key (the free tier does not include it).
  ai_search_unavailable: [429, 'Google web search is not available with this AI key'],
  ai_failed: [502, 'The AI ran into a problem answering this. Try again.'],
};

export class AiError extends HttpError {
  // options: retryable (worth another attempt), retryAfterMs, partialText (what arrived before it
  // failed, so a stopped or broken reply can still be saved), detail (provider detail, logs only).
  constructor(code, options = {}) {
    const [status, message] = KINDS[code] ?? KINDS.ai_failed;
    super(status, code in KINDS ? code : 'ai_failed', options.message ?? message);
    this.retryable = Boolean(options.retryable);
    this.retryAfterMs = options.retryAfterMs ?? null;
    this.partialText = options.partialText ?? '';
    this.detail = options.detail ?? null;
  }
}
