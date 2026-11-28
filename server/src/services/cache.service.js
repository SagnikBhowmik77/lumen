// Cache for repeated identical questions (the brief's "request caching for repeated queries").
// Keys are per person (the answer may use their name) and per day (the prompt holds the date),
// and include everything else that shapes the answer: model, persona, language, bot name.
import crypto from 'node:crypto';
import { config } from '../config.js';
import { ResponseCache } from '../models/index.js';

// "  What is  a HEAP?? " and "what is a heap" are the same question.
export function normalizeQuestion(text) {
  return text.toLowerCase().replace(/\s+/g, ' ').trim().replace(/[\s?!.।]+$/u, '');
}

export function cacheKey(parts) {
  return crypto.createHash('sha256').update(JSON.stringify(parts)).digest('hex');
}

export async function getCached(key) {
  if (config.cacheTtlHours <= 0) return null;
  return ResponseCache.findOneAndUpdate(
    { key, expiresAt: { $gt: new Date() } },
    { $inc: { hits: 1 } },
    { returnDocument: 'after' },
  ).lean();
}

export async function putCached(key, { content, provider, model }) {
  if (config.cacheTtlHours <= 0) return;
  const expiresAt = new Date(Date.now() + config.cacheTtlHours * 3600_000);
  await ResponseCache.updateOne(
    { key },
    { $set: { content, provider, model, expiresAt }, $setOnInsert: { hits: 0 } },
    { upsert: true },
  );
}
