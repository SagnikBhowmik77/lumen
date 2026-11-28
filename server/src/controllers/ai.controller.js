import * as ai from '../services/ai.service.js';
import { usageFor } from '../services/usage.service.js';

export async function status(req, res) {
  res.json(await ai.aiStatus(req.user));
}

export function options(_req, res) {
  res.json(ai.aiOptions());
}

export async function usage(req, res) {
  res.json({ usage: await usageFor(req.user) });
}

export async function ask(req, res) {
  // If the caller hangs up before the answer is ready, stop the AI call too.
  const ctrl = new AbortController();
  res.on('close', () => { if (!res.writableFinished) ctrl.abort(); });
  res.json(await ai.ask(req.user, req.valid.body, { signal: ctrl.signal }));
}
