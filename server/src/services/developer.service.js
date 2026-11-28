// Phase N: for developers.
//   Personal API keys: "lmn_<prefix>_<secret>". Shown once; only a sha256 is stored. A key acts
//   as its owner on the small /api/v1 API (ask, chats, send a message) and uses the same daily
//   limit as the app.
//   Webhooks: a Discord or Slack "incoming webhook" URL. Lumen can post a chat's summary there,
//   and the daily digest if the person ticks it. The URL is a secret, so it is stored encrypted
//   and only allowed to point at Discord's or Slack's webhook hosts (never anywhere else).
import crypto from 'node:crypto';
import { HttpError } from '../errors.js';
import { getProvider } from '../ai/provider.js';
import { ApiKey, User, Webhook } from '../models/index.js';
import { activePath, loadChat } from './chat.service.js';
import { decryptKey, encryptKey } from './aiKey.service.js';
import { assertNotMaintenance } from '../middleware/requireAuth.js';

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const MAX_KEYS = 5;
const MAX_HOOKS = 5;

// Tests swap this for a fake; nothing else does.
let fetcher = (...args) => fetch(...args);
export function __setWebhookFetch(fn) { fetcher = fn ?? ((...args) => fetch(...args)); }

// ---------------------------------------------------------------------------------------------
// API keys

const serializeKey = (k) => ({
  id: String(k._id), name: k.name, preview: `lmn_${k.prefix}_…`, lastUsedAt: k.lastUsedAt, createdAt: k.createdAt,
});

export async function listApiKeys(user) {
  return (await ApiKey.find({ user: user._id, revokedAt: null }).sort({ createdAt: -1 }).lean()).map(serializeKey);
}

export async function createApiKey(user, { name }) {
  if (await ApiKey.countDocuments({ user: user._id, revokedAt: null }) >= MAX_KEYS) throw new HttpError(409, 'too_many_keys', `You can have up to ${MAX_KEYS} keys. Delete one first.`);
  const prefix = crypto.randomBytes(4).toString('hex');
  const key = `lmn_${prefix}_${crypto.randomBytes(24).toString('base64url')}`;
  const row = await ApiKey.create({ user: user._id, name, prefix, hash: sha256(key) });
  // The only time the full key is ever sent.
  return { ...serializeKey(row), key };
}

export async function revokeApiKey(user, id) {
  const r = await ApiKey.updateOne({ _id: id, user: user._id, revokedAt: null }, { $set: { revokedAt: new Date() } });
  if (!r.matchedCount) throw new HttpError(404, 'key_not_found', 'That key does not exist');
}

const KEY_SHAPE = /^lmn_[0-9a-f]{8}_[\w-]{32}$/;
export async function userForApiKey(raw) {
  if (!KEY_SHAPE.test(raw ?? '')) throw new HttpError(401, 'bad_api_key', 'That API key is not valid');
  const row = await ApiKey.findOne({ hash: sha256(raw), revokedAt: null });
  if (!row) throw new HttpError(401, 'bad_api_key', 'That API key is not valid (or was deleted)');
  const user = await User.findById(row.user);
  if (!user) throw new HttpError(401, 'bad_api_key', 'That API key is not valid');
  if (user.disabledAt) throw new HttpError(403, 'account_disabled', 'This account has been disabled by an admin');
  // "Last used", written at most once a minute.
  if (!row.lastUsedAt || Date.now() - row.lastUsedAt.getTime() > 60_000) {
    ApiKey.updateOne({ _id: row._id }, { $set: { lastUsedAt: new Date() } }).catch(() => {});
  }
  return user;
}

// Middleware for /api/v1: "Authorization: Bearer lmn_…".
export async function requireApiKey(req, _res, next) {
  const [scheme, token] = (req.get('authorization') || '').split(' ');
  if (scheme !== 'Bearer' || !token?.startsWith('lmn_')) throw new HttpError(401, 'api_key_required', 'Send your Lumen API key as "Authorization: Bearer lmn_…"');
  req.user = await userForApiKey(token);
  await assertNotMaintenance(req.user);
  next();
}

// ---------------------------------------------------------------------------------------------
// Webhooks

// Only the real webhook endpoints of Discord and Slack, over https, on the default port.
const HOOK_SHAPES = {
  discord: /^https:\/\/(?:discord|discordapp)\.com\/api\/webhooks\/\d{5,30}\/[\w-]{20,200}$/,
  slack: /^https:\/\/hooks\.slack\.com\/services\/[A-Z0-9]{6,20}\/[A-Z0-9]{6,20}\/[A-Za-z0-9]{16,40}$/,
};
export const kindOfUrl = (url) => Object.keys(HOOK_SHAPES).find((k) => HOOK_SHAPES[k].test(url)) ?? null;

const serializeHook = (h) => ({
  id: String(h._id), kind: h.kind, name: h.name, hint: h.hint, events: h.events, lastStatus: h.lastStatus, lastSentAt: h.lastSentAt, createdAt: h.createdAt,
});

export async function listWebhooks(user) {
  return (await Webhook.find({ user: user._id }).sort({ createdAt: -1 }).lean()).map(serializeHook);
}

export async function addWebhook(user, { url, name = '', events = ['chat_summary'] }) {
  const kind = kindOfUrl(url);
  if (!kind) throw new HttpError(400, 'bad_webhook_url', 'Paste a Discord webhook (https://discord.com/api/webhooks/…) or a Slack one (https://hooks.slack.com/services/…)');
  if (await Webhook.countDocuments({ user: user._id }) >= MAX_HOOKS) throw new HttpError(409, 'too_many_webhooks', `You can add up to ${MAX_HOOKS} webhooks`);
  const hint = kind === 'discord' ? `discord.com/…/${url.split('/').at(-2)}` : `hooks.slack.com/…/${url.split('/').at(-3)}`;
  const hook = await Webhook.create({ user: user._id, kind, name: name || (kind === 'discord' ? 'Discord' : 'Slack'), urlCipher: encryptKey(url), hint, events });
  return serializeHook(hook);
}

export async function updateWebhook(user, id, { name, events }) {
  const hook = await Webhook.findOneAndUpdate({ _id: id, user: user._id }, { $set: { ...(name !== undefined && { name }), ...(events && { events }) } }, { returnDocument: 'after' });
  if (!hook) throw new HttpError(404, 'webhook_not_found', 'That webhook does not exist');
  return serializeHook(hook);
}

export async function removeWebhook(user, id) {
  const r = await Webhook.deleteOne({ _id: id, user: user._id });
  if (!r.deletedCount) throw new HttpError(404, 'webhook_not_found', 'That webhook does not exist');
}

// Discord: "content" up to 2000 characters. Slack: "text" (mrkdwn, bold is *x* not **x**).
function payloadFor(kind, title, text) {
  if (kind === 'discord') return { username: 'Lumen', content: `**${title}**\n${text}`.slice(0, 1990), allowed_mentions: { parse: [] } };
  const slackText = text.replace(/\*\*(.+?)\*\*/g, '*$1*');
  return { text: `*${title}*\n${slackText}`.slice(0, 3900) };
}

async function deliver(hook, title, text) {
  const url = decryptKey(hook.urlCipher);
  if (!url || !kindOfUrl(url)) throw new HttpError(409, 'webhook_unreadable', 'This webhook can no longer be read. Delete it and add it again.');
  let status;
  try {
    const res = await fetcher(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payloadFor(hook.kind, title, text)),
      redirect: 'error', signal: AbortSignal.timeout(10_000),
    });
    status = res.ok ? `ok (${res.status})` : `failed (${res.status})`;
  } catch (err) {
    status = `failed (${err.name === 'TimeoutError' ? 'timed out' : 'could not connect'})`;
  }
  await Webhook.updateOne({ _id: hook._id }, { $set: { lastStatus: status, lastSentAt: new Date() } });
  return status;
}

async function ownHook(user, id) {
  const hook = await Webhook.findOne({ _id: id, user: user._id });
  if (!hook) throw new HttpError(404, 'webhook_not_found', 'That webhook does not exist');
  return hook;
}

export async function testWebhook(user, id) {
  const hook = await ownHook(user, id);
  const status = await deliver(hook, '👋 Lumen is connected', `${user.name.split(' ')[0]} connected this channel to Lumen. Chat summaries${hook.events.includes('daily_digest') ? ' and the daily digest' : ''} will arrive here.`);
  if (!status.startsWith('ok')) throw new HttpError(502, 'webhook_failed', `${hook.kind === 'discord' ? 'Discord' : 'Slack'} did not accept it: ${status}`);
  return { status };
}

// A short AI summary of the chat (its current branch) posted to the webhook. Nothing is posted
// if the chat is empty.
export async function sendChatSummary(user, chatId, webhookId) {
  const hook = await ownHook(user, webhookId);
  if (!hook.events.includes('chat_summary')) throw new HttpError(400, 'event_off', 'Chat summaries are switched off for this webhook');
  const chat = await loadChat(user, chatId);
  const path = (await activePath(chat)).filter((m) => m.content && m.status !== 'error').slice(-40);
  if (!path.length) throw new HttpError(400, 'empty_chat', 'This chat has nothing to summarise yet');
  const lines = path.map((m) => `${m.role === 'assistant' ? 'Lumen' : 'Me'}: ${m.content.replace(/\s+/g, ' ').slice(0, 600)}`);
  const r = await getProvider().streamChat({
    user, fast: true, maxOutputTokens: 600,
    system: 'You summarise a chat for a team channel. Be brief and concrete. No preamble.',
    turns: [{ role: 'user', text: `Summarise this chat in at most 120 words as short bullet points ("- "): the question, the answer or decision, and any next steps. Use the chat's language.\n\n${lines.join('\n')}` }],
  });
  const summary = r.text.trim();
  const status = await deliver(hook, `💬 ${chat.title || 'Chat summary'}`, summary);
  if (!status.startsWith('ok')) throw new HttpError(502, 'webhook_failed', `${hook.kind === 'discord' ? 'Discord' : 'Slack'} did not accept it: ${status}`);
  return { status, summary };
}

// Phase R: a workflow step posts its result to one of the person's webhooks.
export async function postToWebhook(user, webhookId, title, text) {
  const hook = await ownHook(user, webhookId);
  const status = await deliver(hook, title, text);
  if (!status.startsWith('ok')) throw new HttpError(502, 'webhook_failed', `${hook.kind === 'discord' ? 'Discord' : 'Slack'} did not accept it: ${status}`);
  return status;
}

// Called after each daily digest is built. Failures are recorded on the webhook, never thrown.
export async function deliverDigest(userId, digest) {
  if (!digest?.items?.length) return 0;
  const hooks = await Webhook.find({ user: userId, events: 'daily_digest' });
  let sent = 0;
  for (const hook of hooks) {
    const status = await deliver(hook, `☀️ Your day (${digest.day})`, digest.items.map((i) => `${i.icon} ${i.text}`).join('\n')).catch(() => 'failed');
    if (status.startsWith('ok')) sent++;
  }
  return sent;
}

export async function removeDeveloperData(userId) {
  await Promise.all([ApiKey.deleteMany({ user: userId }), Webhook.deleteMany({ user: userId })]);
}
