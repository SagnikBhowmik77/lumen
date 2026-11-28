// Phase N: talk to Lumen from Telegram or WhatsApp.
//   Linking: in Settings → Developers the person asks for a one-time code (valid 15 minutes, only
//   its hash is stored) and sends it to the bot ("/start CODE" on Telegram, "link CODE" on
//   WhatsApp). From then on, messages they send there go into one Lumen chat ("Telegram" or
//   "WhatsApp") and the reply is sent back. It uses their normal daily limit.
//   Commands: /new (start a fresh chat), /unlink.
//   Both stay off until their keys are set (config.bridges). Telegram proves each update with the
//   secret_token header; WhatsApp signs each call with the app secret (X-Hub-Signature-256).
import crypto from 'node:crypto';
import { config } from '../config.js';
import { HttpError } from '../errors.js';
import { BridgeCode, BridgeLink, Conversation, User } from '../models/index.js';
import { sendMessage } from './reply.service.js';

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const CODE_MINUTES = 15;
const PROVIDERS = ['telegram', 'whatsapp'];
const NAMES = { telegram: 'Telegram', whatsapp: 'WhatsApp' };

let fetcher = (...args) => fetch(...args);
export function __setBridgeFetch(fn) { fetcher = fn ?? ((...args) => fetch(...args)); }

const tg = () => config.bridges.telegram;
const wa = () => config.bridges.whatsapp;
export const telegramConfigured = () => Boolean(tg().botToken && tg().webhookSecret);
export const whatsappConfigured = () => Boolean(wa().token && wa().phoneNumberId && wa().verifyToken && wa().appSecret);
const configured = (p) => (p === 'telegram' ? telegramConfigured() : whatsappConfigured());

const safeEqual = (a, b) => {
  const x = Buffer.from(String(a)); const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

// Telegram and WhatsApp may deliver the same update twice; remember recent ones for a while.
const seen = new Map();
function firstTime(id) {
  const now = Date.now();
  for (const [k, t] of seen) { if (now - t > 600_000) seen.delete(k); else break; }
  if (seen.has(id)) return false;
  seen.set(id, now);
  return true;
}

// ---------------------------------------------------------------------------------------------
// Sending

let botUsername = null;
export function __resetBridgeCache() { botUsername = null; seen.clear(); }
async function telegramCall(method, body) {
  const res = await fetcher(`https://api.telegram.org/bot${tg().botToken}/${method}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(15_000),
  });
  const data = await res.json().catch(() => ({}));
  if (!data.ok) throw new Error(`Telegram ${method}: ${data.description ?? res.status}`);
  return data.result;
}

async function whatsappSend(to, text) {
  const res = await fetcher(`https://graph.facebook.com/${wa().apiVersion}/${wa().phoneNumberId}/messages`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${wa().token}` },
    body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', to, type: 'text', text: { preview_url: false, body: text.slice(0, 4000) } }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`WhatsApp send: ${res.status}`);
}

// Long replies are split into parts the apps accept (both allow 4096 characters).
export function parts(text, size = 3800) {
  const out = [];
  let rest = text;
  while (rest.length > size) {
    const nl = rest.lastIndexOf('\n', size);
    const cut = nl > size / 2 ? nl : size;
    out.push(rest.slice(0, cut));
    rest = rest.slice(cut).trimStart();
  }
  if (rest) out.push(rest);
  return out.slice(0, 4);
}

async function sendTo(provider, externalId, text) {
  for (const part of parts(text)) {
    if (provider === 'telegram') await telegramCall('sendMessage', { chat_id: externalId, text: part, link_preview_options: { is_disabled: true } });
    else await whatsappSend(externalId, part);
  }
}

// ---------------------------------------------------------------------------------------------
// For the person, in Settings

async function telegramBotName() {
  if (!telegramConfigured()) return null;
  if (!botUsername) botUsername = (await telegramCall('getMe', {}).catch(() => null))?.username ?? null;
  return botUsername;
}

export async function bridgeStatus(user) {
  const links = await BridgeLink.find({ user: user._id }).sort({ createdAt: -1 }).lean();
  const linksFor = (p) => links.filter((l) => l.provider === p).map((l) => ({ id: String(l._id), label: l.label, createdAt: l.createdAt }));
  return {
    telegram: { configured: telegramConfigured(), bot: await telegramBotName(), links: linksFor('telegram') },
    whatsapp: { configured: whatsappConfigured(), number: wa().displayNumber || null, links: linksFor('whatsapp') },
  };
}

export async function linkCode(user, provider) {
  if (!PROVIDERS.includes(provider)) throw new HttpError(404, 'unknown_bridge', 'Unknown app');
  if (!configured(provider)) throw new HttpError(503, 'bridge_off', `${NAMES[provider]} is not set up on this server yet`);
  await BridgeCode.deleteMany({ user: user._id, provider });
  // 8 characters from an alphabet without look-alikes (no 0/O, 1/I/L).
  const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const code = Array.from(crypto.randomBytes(8), (b) => alphabet[b % alphabet.length]).join('');
  const expiresAt = new Date(Date.now() + CODE_MINUTES * 60_000);
  await BridgeCode.create({ user: user._id, provider, codeHash: sha256(`${provider}:${code}`), expiresAt });
  const bot = provider === 'telegram' ? await telegramBotName() : null;
  const link = provider === 'telegram'
    ? (bot ? `https://t.me/${bot}?start=${code}` : null)
    : (wa().displayNumber ? `https://wa.me/${wa().displayNumber}?text=${encodeURIComponent(`link ${code}`)}` : null);
  return { code, expiresAt, link, instruction: provider === 'telegram' ? `Send /start ${code} to the bot` : `Send "link ${code}" to the Lumen WhatsApp number` };
}

export async function unlink(user, id) {
  const r = await BridgeLink.deleteOne({ _id: id, user: user._id });
  if (!r.deletedCount) throw new HttpError(404, 'link_not_found', 'That link does not exist');
}

// Admin: tell Telegram where to send updates (needs API_URL to be this server's public https address).
export async function setupTelegramWebhook() {
  if (!telegramConfigured()) throw new HttpError(503, 'bridge_off', 'Set TELEGRAM_BOT_TOKEN and TELEGRAM_WEBHOOK_SECRET first');
  if (!config.apiUrl.startsWith('https://')) throw new HttpError(400, 'needs_https', 'Telegram needs a public https address: set API_URL to it');
  const url = `${config.apiUrl}/api/bridges/telegram/webhook`;
  await telegramCall('setWebhook', { url, secret_token: tg().webhookSecret, allowed_updates: ['message'], drop_pending_updates: true });
  await telegramCall('setMyCommands', { commands: [{ command: 'new', description: 'Start a new chat' }, { command: 'unlink', description: 'Disconnect your Lumen account' }] });
  return { url, bot: await telegramBotName() };
}

// ---------------------------------------------------------------------------------------------
// Incoming messages (one code path for both apps)

const HELP = {
  telegram: 'Hi! I am Lumen. To chat here, open Lumen → Settings → Developers → Connect Telegram, then send me the code it shows ("/start CODE").',
  whatsapp: 'Hi! I am Lumen. To chat here, open Lumen → Settings → Developers → Connect WhatsApp, then send the code it shows ("link CODE").',
};

async function chatFor(link, user) {
  if (link.chat && await Conversation.exists({ _id: link.chat, owner: user._id })) return link.chat;
  const chat = await Conversation.create({ owner: user._id, title: `${NAMES[link.provider]} chat` });
  await BridgeLink.updateOne({ _id: link._id }, { $set: { chat: chat._id } });
  return chat._id;
}

// Returns the text to send back (or null for nothing). Exported for tests.
export async function handleIncoming(provider, externalId, text, label = '') {
  const body = String(text ?? '').trim();
  if (!body) return null;
  const code = body.match(provider === 'telegram' ? /^\/start\s+([A-Z0-9]{8})$/i : /^link\s+([A-Z0-9]{8})$/i)?.[1];
  if (code) {
    const row = await BridgeCode.findOneAndDelete({ provider, codeHash: sha256(`${provider}:${code.toUpperCase()}`), expiresAt: { $gt: new Date() } });
    if (!row) return 'That code is wrong or has expired. Make a new one in Lumen → Settings → Developers.';
    const user = await User.findById(row.user, { name: 1 }).lean();
    if (!user) return 'That account no longer exists.';
    await BridgeLink.findOneAndUpdate({ provider, externalId }, { $set: { user: user._id, label: label.slice(0, 80), chat: null } }, { upsert: true });
    return `✅ Linked to ${user.name.split(' ')[0]}'s Lumen account. Just type your question. /new starts a fresh chat, /unlink disconnects.`;
  }
  const link = await BridgeLink.findOne({ provider, externalId });
  if (!link) return HELP[provider];
  if (/^\/unlink$/i.test(body)) {
    await link.deleteOne();
    return 'Disconnected. Your chats stay in Lumen.';
  }
  if (/^\/new$/i.test(body)) {
    await BridgeLink.updateOne({ _id: link._id }, { $set: { chat: null } });
    return '🆕 New chat started. Ask away.';
  }
  if (/^\/start$/i.test(body)) return 'You are already linked. Just type your question.';
  const user = await User.findById(link.user);
  if (!user || user.disabledAt) return 'This Lumen account is not available.';
  try {
    const chatId = await chatFor(link, user);
    const { reply, skipped } = await sendMessage(user, chatId, body.slice(0, 4000));
    if (skipped || !reply) return null;
    if (reply.status === 'error') return 'Sorry, I could not answer just now. Please try again in a minute.';
    return reply.content || null;
  } catch (err) {
    if (err instanceof HttpError) return `⚠️ ${err.message}`;
    throw err;
  }
}

async function respond(provider, externalId, text, label) {
  try {
    const out = await handleIncoming(provider, externalId, text, label);
    if (out) await sendTo(provider, externalId, out);
  } catch (err) {
    console.warn(`${NAMES[provider]} bridge: ${err.message}`);
  }
}

// POST /api/bridges/telegram/webhook. Returns a promise for the reply (the route answers
// Telegram at once and lets it finish on its own).
export function telegramUpdate(headers, update) {
  if (!telegramConfigured()) throw new HttpError(404, 'bridge_off', 'Telegram is not set up');
  if (!safeEqual(headers['x-telegram-bot-api-secret-token'] ?? '', tg().webhookSecret)) throw new HttpError(401, 'bad_secret', 'Unknown sender');
  const m = update?.message;
  if (!m?.chat || m.chat.type !== 'private' || typeof m.text !== 'string') return Promise.resolve();
  if (!firstTime(`tg:${update.update_id}`)) return Promise.resolve();
  const label = [m.from?.first_name, m.from?.username && `@${m.from.username}`].filter(Boolean).join(' ');
  return respond('telegram', String(m.chat.id), m.text, label);
}

// GET /api/bridges/whatsapp/webhook: Meta's one-time check when the webhook is saved.
export function whatsappVerify(query) {
  if (!whatsappConfigured()) throw new HttpError(404, 'bridge_off', 'WhatsApp is not set up');
  if (query['hub.mode'] === 'subscribe' && safeEqual(query['hub.verify_token'] ?? '', wa().verifyToken)) return String(query['hub.challenge'] ?? '');
  throw new HttpError(403, 'bad_verify_token', 'Verify token does not match');
}

// POST /api/bridges/whatsapp/webhook: checked against the app secret over the raw body.
export function whatsappUpdate(headers, rawBody, payload) {
  if (!whatsappConfigured()) throw new HttpError(404, 'bridge_off', 'WhatsApp is not set up');
  const expected = `sha256=${crypto.createHmac('sha256', wa().appSecret).update(rawBody ?? Buffer.alloc(0)).digest('hex')}`;
  if (!rawBody || !safeEqual(headers['x-hub-signature-256'] ?? '', expected)) throw new HttpError(401, 'bad_signature', 'Signature does not match');
  const jobs = [];
  for (const entry of payload?.entry ?? []) {
    for (const change of entry.changes ?? []) {
      const value = change.value ?? {};
      const names = new Map((value.contacts ?? []).map((c) => [c.wa_id, c.profile?.name ?? '']));
      for (const m of value.messages ?? []) {
        if (m.type !== 'text' || !firstTime(`wa:${m.id}`)) continue;
        jobs.push(respond('whatsapp', String(m.from), m.text?.body, names.get(m.from) ?? ''));
      }
    }
  }
  return Promise.all(jobs);
}

export async function removeBridgeData(userId) {
  await Promise.all([BridgeLink.deleteMany({ user: userId }), BridgeCode.deleteMany({ user: userId })]);
}
