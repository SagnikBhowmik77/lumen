import { Router } from 'express';
import { objectId } from '../schemas/auth.schemas.js';
import { HttpError } from '../errors.js';
import { requireDb } from '../db.js';
import { validate } from '../middleware/validate.js';
import { requireAuth } from '../middleware/requireAuth.js';
import { createAiLimiter } from '../middleware/rateLimits.js';
import * as ctrl from '../controllers/chat.controller.js';
import {
  chatParams, messageParams, createChatSchema, updateChatSchema, listChatsQuery, searchQuery, sendMessageSchema, feedbackSchema,
  branchSchema, translateSchema, editMessageSchema, regenerateSchema, reactionSchema, exportQuery,
} from '../schemas/chat.schemas.js';
import { requireAuthConfigured } from './auth.routes.js';
import { track } from '../middleware/requireAuth.js';
import { requireFeature } from '../services/site.service.js';
import { createCanvas, listCanvases } from '../services/canvas.service.js';
import { canvasCreateSchema } from './media.routes.js';
import { pollParams, voteSchema } from './tools.routes.js';
import { getPoll, votePoll } from '../services/tools.service.js';
import { publishPoll } from '../realtime.js';
import { z } from 'zod';
import * as trust from '../services/trust.service.js';
import { scoreChat } from '../services/modes.service.js';
import * as roomTools from '../services/roomTools.service.js';
import { postToRoom } from '../services/reply.service.js';
import { publishChatUpdated, streamTo } from '../realtime.js';
import * as docs from '../controllers/document.controller.js';
import { attachSchema, chatDocumentParams } from './document.routes.js';
import * as room from '../controllers/room.controller.js';
import { memberParams } from './room.routes.js';

// /api/chats: conversations, their messages, search, tags and ratings.
export function chatRouter() {
  const router = Router();
  router.use(requireAuthConfigured, requireDb, requireAuth);

  router.get('/', validate({ query: listChatsQuery }), ctrl.list);
  router.post('/', validate({ body: createChatSchema }), async (req, res, next) => {
    // Temporary chats can be switched off by an admin.
    if (req.valid.body.temporary) await requireFeature('temporary_chats')(req, res, () => {});
    next();
  }, ctrl.create);
  // Before /:id so "search" and "tags" are not read as chat ids.
  router.get('/search', validate({ query: searchQuery }), track('search'), ctrl.search);
  router.get('/tags', ctrl.tags);
  // Phase P: the trash bin and bulk actions.
  const trash = () => import('../services/trash.service.js');
  const idList = z.array(objectId).min(1).max(100);
  router.get('/trash', async (req, res) => res.json({ chats: await (await trash()).listTrash(req.user) }));
  router.post('/trash/restore', validate({ body: z.object({ ids: idList }) }), async (req, res) => res.json(await (await trash()).restoreChats(req.user, req.valid.body.ids)));
  router.delete('/trash', async (req, res) => res.json(await (await trash()).emptyTrash(req.user)));
  router.post('/bulk', validate({ body: z.object({
    ids: idList, action: z.enum(['delete', 'archive', 'unarchive', 'move', 'tag', 'restore', 'purge', 'export']),
    category: z.string().max(40).optional(), tag: z.string().trim().toLowerCase().min(1).max(30).optional(), format: z.enum(['md', 'txt']).default('md'),
  }) }), track('bulk_action'), async (req, res) => {
    const r = await (await trash()).bulk(req.user, req.valid.body);
    if (req.valid.body.action !== 'export') return res.json(r);
    res.set('Content-Type', r.contentType).set('Content-Disposition', `attachment; filename="${r.filename}"`).send(r.body);
  });

  const byId = validate({ params: chatParams });
  router.get('/:id', byId, ctrl.get);
  router.patch('/:id', byId, validate({ body: updateChatSchema }), async (req, res, next) => {
    if (req.valid.body.mode?.id && req.valid.body.mode.id !== 'none') {
      let ok = false;
      await requireFeature('chat_modes')(req, res, () => { ok = true; });
      if (!ok) return;
      track(`mode_${req.valid.body.mode.id}`)(req, res, () => {});
    }
    if (req.valid.body.devilsAdvocate) {
      let ok = false;
      await requireFeature('devils_advocate')(req, res, () => { ok = true; });
      if (!ok) return;
    }
    next();
  }, ctrl.update);
  router.delete('/:id', byId, ctrl.remove);
  const aiLimit = createAiLimiter();
  router.post('/:id/messages', byId, aiLimit, validate({ body: sendMessageSchema }), track('chat_message'), async (req, _res, next) => {
    if (req.valid.body.webSearch) track('web_search')(req, _res, () => {});
    if (req.valid.body.imageIds?.length) track('image_message')(req, _res, () => {});
    next();
  }, ctrl.send);
  router.post('/:id/stop', byId, ctrl.stop);
  router.post('/:id/branch', byId, validate({ body: branchSchema }), ctrl.branch);
  // Phase B: merge a side thread back, export, share links.
  router.post('/:id/merge', byId, requireFeature('threads'), aiLimit, track('thread_merge'), ctrl.merge);
  router.get('/:id/export', byId, validate({ query: exportQuery }), track('export'), ctrl.exportChat);
  router.post('/:id/share', byId, requireFeature('share_links'), track('share_link'), ctrl.share);
  router.get('/:id/shares', byId, ctrl.shares);
  // Canvas: documents and code opened beside the chat.
  router.get('/:id/canvases', byId, requireFeature('canvas'), async (req, res) => res.json(await listCanvases(req.user, req.valid.params.id)));
  router.post('/:id/canvases', byId, requireFeature('canvas'), validate({ body: canvasCreateSchema }), track('canvas'),
    async (req, res) => res.status(201).json({ canvas: await createCanvas(req.user, req.valid.params.id, req.valid.body) }));
  // PDFs the chat answers from: anyone in the chat can see them; the owner attaches and detaches.
  router.get('/:id/documents', byId, docs.forChat);
  router.post('/:id/documents', byId, requireFeature('documents'), validate({ body: attachSchema }), docs.attach);
  router.delete('/:id/documents/:documentId', validate({ params: chatDocumentParams }), docs.detach);
  // Group room: who is in it (members), invite link and closing (owner), removing / leaving.
  router.get('/:id/room', byId, room.info);
  router.post('/:id/room/invite', byId, requireFeature('rooms'), track('room_invite'), room.invite);
  router.delete('/:id/room/invite', byId, room.revoke);
  router.delete('/:id/room', byId, room.close);
  router.delete('/:id/room/members/:userId', validate({ params: memberParams }), room.removeMember);
  // Phase Z2: the host (or an admin) removes a message from the room; everyone sees it go.
  router.delete('/:id/room/messages/:messageId', validate({ params: z.object({ id: objectId, messageId: objectId }) }), async (req, res) => {
    const { removeRoomMessage } = await import('../services/moderation.service.js');
    const m = await removeRoomMessage(req.user, req.valid.params.id, req.valid.params.messageId);
    const { publishMessage } = await import('../realtime.js');
    publishMessage(req.valid.params.id, m);
    res.status(204).end();
  });

  const byMessage = validate({ params: messageParams });
  router.post('/:id/messages/:messageId/regenerate', byMessage, aiLimit, validate({ body: regenerateSchema }), async (req, res, next) => {
    // A rewrite (style / level) is its own switchable feature.
    if (req.valid.body.style || req.valid.body.level) {
      await requireFeature('rewrite')(req, res, () => {});
      track(req.valid.body.level ? 'complexity' : 'rewrite')(req, res, () => {});
    } else track('regenerate')(req, res, () => {});
    next();
  }, ctrl.regenerate);
  router.post('/:id/messages/:messageId/edit', byMessage, aiLimit, track('edit_question'), validate({ body: editMessageSchema }), ctrl.edit);
  router.put('/:id/messages/:messageId/feedback', byMessage, validate({ body: feedbackSchema }), track('rating'), ctrl.rate);
  router.delete('/:id/messages/:messageId/feedback', byMessage, ctrl.unrate);
  // Fast-model helpers on one message (cached per message): translation, calendar event.
  router.post('/:id/messages/:messageId/translate', byMessage, requireFeature('translate'), aiLimit, track('translate'), validate({ body: translateSchema }), ctrl.translate);
  router.post('/:id/messages/:messageId/fork', byMessage, track('fork'), ctrl.fork);
  router.post('/:id/messages/:messageId/thread', byMessage, requireFeature('threads'), track('thread'), ctrl.thread);
  router.put('/:id/pins/:messageId', byMessage, track('pin_message'), ctrl.pin);
  router.delete('/:id/pins/:messageId', byMessage, ctrl.pin);
  router.post('/:id/messages/:messageId/reactions', byMessage, validate({ body: reactionSchema }), track('reaction'), ctrl.react);
  router.get('/:id/messages/:messageId/versions', byMessage, ctrl.versions);
  // Polls inside replies (shared live with everyone in the chat).
  router.get('/:id/messages/:messageId/polls/:index', validate({ params: pollParams }), async (req, res) => {
    const { id, messageId, index } = req.valid.params;
    res.json({ poll: await getPoll(req.user, id, messageId, index) });
  });
  router.post('/:id/messages/:messageId/polls/:index/vote', validate({ params: pollParams, body: voteSchema }), track('poll_vote'), async (req, res) => {
    const { id, messageId, index } = req.valid.params;
    const result = await votePoll(req.user, id, messageId, index, req.valid.body.option);
    publishPoll(result);
    res.json({ poll: result.poll });
  });
  router.post('/:id/messages/:messageId/calendar', byMessage, requireFeature('calendar'), aiLimit, track('calendar'), ctrl.calendar);
  // Phase L: report a reply (to the admins; a guardian hears that a report was made).
  router.post('/:id/messages/:messageId/report', byMessage, requireFeature('report_reply'), validate({ body: z.object({
    reason: z.enum(['harmful', 'wrong', 'inappropriate', 'privacy', 'other']), note: z.string().trim().max(1000).optional(),
  }) }), track('report_reply'), async (req, res) => {
    const { reportReply } = await import('../services/security.service.js');
    res.status(201).json(await reportReply(req.user, req.valid.params.id, req.valid.params.messageId, req.valid.body));
  });
  // Phase J: group room tools. Settings and templates are the host's; the rest is for everyone in the room.
  router.patch('/:id/room/settings', byId, requireFeature('room_controls'), validate({ body: z.object({
    aiMode: z.enum(roomTools.AI_MODES), aiLimit: z.number().int().min(1).max(500).nullable(), allowAnonymous: z.boolean(),
    recap: z.boolean(), instructions: z.string().trim().max(1000),
    icon: z.string().trim().max(16), banner: objectId.nullable(), rules: z.string().trim().max(1500), welcome: z.string().trim().max(500),
  }).partial().strict() }), track('room_settings'), async (req, res) => {
    const settings = await roomTools.updateRoomSettings(req.user, req.valid.params.id, req.valid.body);
    await publishChatUpdated(req.user, req.valid.params.id);
    res.json({ settings });
  });
  router.post('/:id/room/template', byId, requireFeature('room_controls'), validate({ body: z.object({ template: z.enum(Object.keys(roomTools.TEMPLATES)) }) }), track('room_template'),
    async (req, res) => {
      const out = await roomTools.applyTemplate(req.user, req.valid.params.id, req.valid.body.template);
      await publishChatUpdated(req.user, req.valid.params.id);
      res.json(out);
    });
  router.post('/:id/room/catch-up', byId, requireFeature('catch_up'), aiLimit, track('catch_up'), async (req, res) => res.json(await roomTools.catchUp(req.user, req.valid.params.id)));
  router.post('/:id/room/decide', byId, requireFeature('decision_helper'), aiLimit, validate({ body: z.object({ question: z.string().trim().max(300).optional() }) }), track('decision_helper'),
    async (req, res) => res.status(201).json(await roomTools.decide(req.user, req.valid.params.id, req.valid.body.question)));
  router.post('/:id/room/recap', byId, requireFeature('room_recap'), aiLimit, track('room_recap'), async (req, res) => res.status(201).json(await roomTools.recapNow(req.user, req.valid.params.id)));
  const todoParams = validate({ params: z.object({ id: objectId, todoId: objectId }) });
  router.get('/:id/todos', byId, requireFeature('room_todos'), async (req, res) => res.json({ todos: await roomTools.listTodos(req.user, req.valid.params.id) }));
  router.post('/:id/todos', byId, requireFeature('room_todos'), validate({ body: z.object({ text: z.string().trim().min(1).max(200) }) }), track('room_todo'),
    async (req, res) => res.status(201).json({ todos: await roomTools.addTodo(req.user, req.valid.params.id, req.valid.body.text) }));
  router.patch('/:id/todos/:todoId', todoParams, requireFeature('room_todos'), validate({ body: z.object({ done: z.boolean() }) }),
    async (req, res) => res.json({ todos: await roomTools.setTodo(req.user, req.valid.params.id, req.valid.params.todoId, req.valid.body.done) }));
  router.delete('/:id/todos/:todoId', todoParams, requireFeature('room_todos'), async (req, res) => res.json({ todos: await roomTools.deleteTodo(req.user, req.valid.params.id, req.valid.params.todoId) }));
  router.post('/:id/bill/read', byId, requireFeature('bill_splitter'), aiLimit, validate({ body: z.object({ text: z.string().max(4000).optional(), imageId: objectId.optional() }) }), track('bill_read'),
    async (req, res) => res.json({ bill: await roomTools.readBill(req.user, req.valid.params.id, req.valid.body) }));
  router.post('/:id/bill/split', byId, requireFeature('bill_splitter'), validate({ body: z.object({
    items: z.array(z.object({ name: z.string().trim().min(1).max(80), amount: z.number().min(0).max(1e7), people: z.array(z.string().trim().min(1).max(80)).max(30).optional() })).min(1).max(60),
    tax: z.number().min(0).max(1e7).default(0), discount: z.number().min(0).max(1e7).default(0),
    people: z.array(z.string().trim().min(1).max(80)).min(1).max(30), paidBy: z.string().trim().min(1).max(80), post: z.boolean().default(false),
  }) }), track('bill_split'), async (req, res) => {
    const { items, tax, discount, people, paidBy, post } = req.valid.body;
    if (!people.includes(paidBy)) throw new HttpError(400, 'payer_not_listed', 'The person who paid must be one of the people');
    const split = roomTools.splitBill({ items, tax, discount }, people, paidBy);
    if (post) {
      const rows = split.shares.map((x) => `| ${x.person} | ₹${x.amount.toLocaleString('en-IN')} | ${x.owes ? `owes ${paidBy} ₹${x.owes.toLocaleString('en-IN')}` : 'paid'} |`);
      const content = `💸 **Bill split** — total ₹${split.total.toLocaleString('en-IN')}, paid by ${paidBy}\n\n| Person | Share | |\n|---|---|---|\n${rows.join('\n')}`;
      await postToRoom(req.user, req.valid.params.id, content, streamTo(req.user, req.valid.params.id));
    }
    res.json({ split });
  });
  // Phase G: "End & score" for roleplay, language partner and debate chats.
  router.post('/:id/score', byId, requireFeature('chat_modes'), aiLimit, track('mode_score'), async (req, res) => res.json(await scoreChat(req.user, req.valid.params.id)));
  // Phase E: trust (fact check by a second model, what went into a reply) and Indian languages.
  router.post('/:id/messages/:messageId/fact-check', byMessage, requireFeature('fact_check'), aiLimit, track('fact_check'), async (req, res) => {
    const { id, messageId } = req.valid.params;
    res.json(await trust.factCheck(req.user, id, messageId));
  });
  router.get('/:id/messages/:messageId/why', byMessage, track('why_panel'), async (req, res) => {
    const { id, messageId } = req.valid.params;
    res.json({ why: await trust.whyOf(req.user, id, messageId) });
  });
  router.post('/:id/messages/:messageId/script', byMessage, requireFeature('script_toggle'), aiLimit, track('script_toggle'),
    validate({ body: z.object({ to: z.enum(Object.keys(trust.SCRIPTS)) }) }), async (req, res) => {
      const { id, messageId } = req.valid.params;
      res.json(await trust.changeScript(req.user, id, messageId, req.valid.body.to));
    });
  router.post('/:id/messages/:messageId/parents', byMessage, requireFeature('explain_parents'), aiLimit, track('explain_parents'),
    validate({ body: z.object({ language: z.enum(trust.PARENTS) }) }), async (req, res) => {
      const { id, messageId } = req.valid.params;
      res.json(await trust.explainToParents(req.user, id, messageId, req.valid.body.language));
    });
  return router;
}
