// Phase N: for developers.
// /api/developer (signed in to the app):
//   GET /keys · POST /keys {name} (the full key is in this answer only) · DELETE /keys/:id
//   GET /webhooks · POST /webhooks {url, name, events} · PATCH /webhooks/:id {name, events}
//   DELETE /webhooks/:id · POST /webhooks/:id/test · POST /webhooks/:id/summary {chatId}
// /api/v1 (with "Authorization: Bearer lmn_…", a personal API key; same daily limit as the app):
//   GET /me · POST /ask {question, personaId?} · GET /chats?page&limit · POST /chats {title?}
//   GET /chats/:id · POST /chats/:id/messages {content}
import { Router } from 'express';
import { z } from 'zod';
import { requireDb } from '../db.js';
import { validate } from '../middleware/validate.js';
import { requireAuth, track } from '../middleware/requireAuth.js';
import { createAiLimiter } from '../middleware/rateLimits.js';
import { requireFeature } from '../services/site.service.js';
import { objectId } from '../schemas/auth.schemas.js';
import * as dev from '../services/developer.service.js';
import { ask } from '../services/ai.service.js';
import { usageFor } from '../services/usage.service.js';
import { createChat, getChat, listChats, serializeMessage } from '../services/chat.service.js';
import { sendMessage } from '../services/reply.service.js';
import { requireAuthConfigured } from './auth.routes.js';
import { config } from '../config.js';
import { HttpError } from '../errors.js';

const id = validate({ params: z.object({ id: objectId }) });
const events = z.array(z.enum(['daily_digest', 'chat_summary'])).min(1).max(2);

export function developerRouter() {
  const router = Router();
  router.use(requireAuthConfigured, requireDb, requireAuth);

  const keys = requireFeature('developer_api');
  router.get('/keys', keys, async (req, res) => res.json({ keys: await dev.listApiKeys(req.user) }));
  router.post('/keys', keys, validate({ body: z.object({ name: z.string().trim().min(1).max(60) }) }), track('api_key_create'),
    async (req, res) => res.status(201).json({ key: await dev.createApiKey(req.user, req.valid.body) }));
  router.delete('/keys/:id', keys, id, async (req, res) => { await dev.revokeApiKey(req.user, req.valid.params.id); res.status(204).end(); });

  const hooks = requireFeature('webhooks');
  router.get('/webhooks', hooks, async (req, res) => res.json({ webhooks: await dev.listWebhooks(req.user) }));
  router.post('/webhooks', hooks, validate({ body: z.object({ url: z.string().trim().max(400), name: z.string().trim().max(60).default(''), events: events.default(['chat_summary']) }) }), track('webhook_add'),
    async (req, res) => res.status(201).json({ webhook: await dev.addWebhook(req.user, req.valid.body) }));
  router.patch('/webhooks/:id', hooks, id, validate({ body: z.object({ name: z.string().trim().max(60), events }).partial().refine((b) => Object.keys(b).length > 0, 'Send at least one change') }),
    async (req, res) => res.json({ webhook: await dev.updateWebhook(req.user, req.valid.params.id, req.valid.body) }));
  router.delete('/webhooks/:id', hooks, id, async (req, res) => { await dev.removeWebhook(req.user, req.valid.params.id); res.status(204).end(); });
  router.post('/webhooks/:id/test', hooks, id, async (req, res) => res.json(await dev.testWebhook(req.user, req.valid.params.id)));
  router.post('/webhooks/:id/summary', hooks, createAiLimiter(), id, validate({ body: z.object({ chatId: objectId }) }), track('webhook_summary'),
    async (req, res) => res.json(await dev.sendChatSummary(req.user, req.valid.body.chatId, req.valid.params.id)));
  return router;
}

// Phase Y: the browser extension asks about the page that is open. The page text goes in as a pasted
// attachment of a real chat (so it continues in the app), and follow-ups pass the chatId back.
const pageBody = z.object({
  question: z.string().trim().min(1, 'Type a question').max(8000),
  url: z.string().trim().max(2000).refine((u) => { try { return ['http:', 'https:'].includes(new URL(u).protocol); } catch { return false; } }, 'Only web pages (http or https) can be read'),
  title: z.string().trim().max(200).default(''),
  text: z.string().max(60_000).default(''),
  selection: z.string().max(8000).default(''),
  chatId: objectId.optional(),
});

async function askAboutPage(user, body) {
  const { question, url, title, text, selection, chatId } = body;
  const host = new URL(url).hostname;
  if (chatId) {
    const r = await sendMessage(user, chatId, question);
    return { chatId, r };
  }
  const page = text.trim();
  if (!page && !selection.trim()) throw new HttpError(400, 'empty_page', 'This page has no text Lumen can read');
  const chat = await createChat(user, { title: `About: ${title || host}`.slice(0, 120) });
  const header = `Web page: ${title || host}\nAddress: ${url}`;
  const attachments = [{ name: (title || host).slice(0, 100), text: `${header}\n\n${page || '(only the selected part was sent)'}`.slice(0, 60_000) }];
  const content = selection.trim() ? `About this part of the page:\n"${selection.trim().slice(0, 4000)}"\n\n${question}` : question;
  const r = await sendMessage(user, chat.id, content, {}, { attachments });
  return { chatId: chat.id, r };
}

export function v1Router() {
  const router = Router();
  router.use(requireDb, dev.requireApiKey, requireFeature('developer_api'), track('api_v1'));
  const aiLimit = createAiLimiter();

  router.get('/me', async (req, res) => res.json({
    id: String(req.user._id), name: req.user.name, email: req.user.email, usage: await usageFor(req.user),
  }));
  router.post('/ask', aiLimit, validate({ body: z.object({ question: z.string().trim().min(1).max(8000), personaId: objectId.optional() }) }), async (req, res) => {
    const r = await ask(req.user, req.valid.body);
    res.json({ answer: r.answer, model: r.model, fromCache: r.fromCache, usage: r.usage });
  });
  router.post('/page', aiLimit, validate({ body: pageBody }), track('extension_ask'), async (req, res) => {
    const { chatId, r } = await askAboutPage(req.user, req.valid.body);
    res.json({
      chatId: String(chatId),
      openUrl: `${config.appUrl}/?chat=${chatId}`,
      reply: r.reply ? serializeMessage(r.reply, { me: req.user }) : null,
      usage: await usageFor(req.user),
    });
  });
  router.get('/chats', validate({ query: z.object({ page: z.coerce.number().int().min(1).default(1), limit: z.coerce.number().int().min(1).max(50).default(20) }) }),
    async (req, res) => res.json(await listChats(req.user, req.valid.query)));
  router.post('/chats', validate({ body: z.object({ title: z.string().trim().max(120).optional() }) }),
    async (req, res) => res.status(201).json({ chat: await createChat(req.user, req.valid.body) }));
  router.get('/chats/:id', id, async (req, res) => res.json(await getChat(req.user, req.valid.params.id)));
  router.post('/chats/:id/messages', aiLimit, id, validate({ body: z.object({ content: z.string().trim().min(1).max(8000) }) }), async (req, res) => {
    const r = await sendMessage(req.user, req.valid.params.id, req.valid.body.content);
    res.json({
      message: serializeMessage(r.userMessage, { me: req.user }),
      reply: r.reply ? serializeMessage(r.reply, { me: req.user }) : null,
      usage: await usageFor(req.user),
    });
  });
  return router;
}
