// Phase R: automations and agents.
// /api/automations (signed in):
//   Scheduled prompts: GET /schedules · POST /schedules · PATCH /schedules/:id · DELETE /schedules/:id
//     POST /schedules/:id/run (now)
//   Workflows: GET /workflows · POST /workflows · PUT /workflows/:id · DELETE /workflows/:id
//     POST /workflows/:id/run · GET /runs?workflowId= · GET /runs/:id
// /api/agent: GET /tools · POST /runs {goal} · GET /runs · GET /runs/:id · POST /runs/:id/stop · POST /runs/:id/save
// /api/mcp: GET / · POST /probe {url, token?} · POST / {name, url, token?} · POST /:id/refresh
//   PATCH /:id {enabled} · DELETE /:id
// /api/integrations: GET / · GET /:provider/start · GET /:provider/callback (from Google / Notion)
//   DELETE /:provider · POST /google/calendar {chatId, messageId} · POST /google/gmail-draft
//   GET /google/drive?q= · GET /notion/pages?q= · POST /import {provider, id}
import { Router } from 'express';
import { z } from 'zod';
import { requireDb } from '../db.js';
import { validate } from '../middleware/validate.js';
import { requireAuth, track } from '../middleware/requireAuth.js';
import { createAiLimiter } from '../middleware/rateLimits.js';
import { requireFeature } from '../services/site.service.js';
import { objectId } from '../schemas/auth.schemas.js';
import { Message, WORKFLOW_STEPS } from '../models/index.js';
import * as auto from '../services/automation.service.js';
import * as agent from '../services/agent.service.js';
import * as mcp from '../services/mcp.service.js';
import * as integ from '../services/integrations.service.js';
import { eventFromMessage } from '../services/extras.service.js';
import { loadChat } from '../services/chat.service.js';
import { requireAuthConfigured } from './auth.routes.js';

const id = validate({ params: z.object({ id: objectId }) });
const repeat = z.object({
  every: z.enum(['day', 'weekdays', 'week']), days: z.array(z.number().int().min(0).max(6)).max(7).default([]),
  hour: z.number().int().min(0).max(23), minute: z.number().int().min(0).max(59).default(0),
});
const news = z.object({ language: z.enum(['en', 'bn', 'hi']).default('en'), topic: z.string().trim().max(60).default('') }).nullable();
const scheduleFields = {
  title: z.string().trim().min(1).max(80), prompt: z.string().trim().min(3).max(2000), repeat, news, enabled: z.boolean(),
};
const scheduleBody = z.object({ ...scheduleFields, news: news.default(null), enabled: z.boolean().default(true) });
const schedulepatch = z.object(scheduleFields).partial();
const workflowBody = z.object({
  name: z.string().trim().min(1).max(80),
  steps: z.array(z.object({
    type: z.enum(WORKFLOW_STEPS),
    config: z.record(z.string().max(40), z.union([z.string().max(30_000), z.number(), z.boolean()])).default({}),
  })).min(2).max(8),
  repeat: repeat.nullable().default(null),
});
const provider = validate({ params: z.object({ provider: z.enum(['google', 'notion']) }) });
const search = validate({ query: z.object({ q: z.string().trim().max(100).default('') }) });

export function automationRouter() {
  const router = Router();
  router.use(requireAuthConfigured, requireDb, requireAuth);
  const sched = requireFeature('scheduled_prompts');
  const wf = requireFeature('workflows');

  router.get('/schedules', sched, async (req, res) => res.json({ schedules: await auto.listSchedules(req.user) }));
  router.post('/schedules', sched, validate({ body: scheduleBody }), track('schedule_create'),
    async (req, res) => res.status(201).json({ schedule: await auto.createSchedule(req.user, req.valid.body) }));
  router.patch('/schedules/:id', sched, id, validate({ body: schedulepatch }),
    async (req, res) => res.json({ schedule: await auto.updateSchedule(req.user, req.valid.params.id, req.valid.body) }));
  router.delete('/schedules/:id', sched, id, async (req, res) => { await auto.removeSchedule(req.user, req.valid.params.id); res.status(204).end(); });
  router.post('/schedules/:id/run', sched, createAiLimiter(), id,
    async (req, res) => res.json({ schedule: await auto.runScheduleNow(req.user, req.valid.params.id) }));

  router.get('/workflows', wf, async (req, res) => res.json({ workflows: await auto.listWorkflows(req.user) }));
  router.post('/workflows', wf, validate({ body: workflowBody }), track('workflow_create'),
    async (req, res) => res.status(201).json({ workflow: await auto.saveWorkflow(req.user, null, req.valid.body) }));
  router.put('/workflows/:id', wf, id, validate({ body: workflowBody }),
    async (req, res) => res.json({ workflow: await auto.saveWorkflow(req.user, req.valid.params.id, req.valid.body) }));
  router.delete('/workflows/:id', wf, id, async (req, res) => { await auto.removeWorkflow(req.user, req.valid.params.id); res.status(204).end(); });
  router.post('/workflows/:id/run', wf, createAiLimiter(), id, track('workflow_run'),
    async (req, res) => res.status(202).json({ run: await auto.startWorkflow(req.user, req.valid.params.id) }));
  router.get('/runs', wf, validate({ query: z.object({ workflowId: objectId.optional() }) }),
    async (req, res) => res.json({ runs: await auto.listRuns(req.user, req.valid.query) }));
  router.get('/runs/:id', wf, id, async (req, res) => res.json({ run: await auto.getRun(req.user, req.valid.params.id) }));
  return router;
}

export function agentRouter() {
  const router = Router();
  router.use(requireAuthConfigured, requireDb, requireAuth, requireFeature('agent_mode'));
  router.get('/tools', async (req, res) => res.json({ tools: await agent.availableTools(req.user) }));
  router.post('/runs', createAiLimiter(), validate({ body: z.object({ goal: z.string().trim().min(5).max(2000) }) }), track('agent_run'),
    async (req, res) => res.status(202).json({ run: await agent.startAgent(req.user, req.valid.body) }));
  router.get('/runs', async (req, res) => res.json({ runs: await agent.listRuns(req.user) }));
  router.get('/runs/:id', id, async (req, res) => res.json({ run: await agent.getRun(req.user, req.valid.params.id) }));
  router.post('/runs/:id/stop', id, async (req, res) => res.json({ run: await agent.stopRun(req.user, req.valid.params.id) }));
  router.post('/runs/:id/save', id, async (req, res) => res.json(await agent.saveRunAsChat(req.user, req.valid.params.id)));
  return router;
}

export function mcpRouter() {
  const router = Router();
  router.use(requireAuthConfigured, requireDb, requireAuth, requireFeature('mcp'));
  const body = z.object({ name: z.string().trim().max(60).default(''), url: z.string().trim().url().max(500), token: z.string().trim().max(2000).default('') });
  router.get('/', async (req, res) => res.json({ servers: await mcp.listServers(req.user) }));
  router.post('/probe', validate({ body }), async (req, res) => res.json(await mcp.probeServer(req.valid.body.url, req.valid.body.token)));
  router.post('/', validate({ body }), track('mcp_add'), async (req, res) => res.status(201).json({ server: await mcp.addServer(req.user, req.valid.body) }));
  router.post('/:id/refresh', id, async (req, res) => res.json({ server: await mcp.refreshServer(req.user, req.valid.params.id) }));
  router.patch('/:id', id, validate({ body: z.object({ enabled: z.boolean() }) }),
    async (req, res) => res.json({ server: await mcp.setServerEnabled(req.user, req.valid.params.id, req.valid.body.enabled) }));
  router.delete('/:id', id, async (req, res) => { await mcp.removeServer(req.user, req.valid.params.id); res.status(204).end(); });
  return router;
}

export function integrationsRouter() {
  const router = Router();
  // Google / Notion send the browser back here (no Lumen token on that request). It only passes
  // the code on to the app page, which finishes the connection while signed in (POST /finish).
  router.get('/:provider/callback', provider, (req, res) => {
    const s = (v) => (typeof v === 'string' ? v : '');
    res.redirect(302, integ.callbackRedirect(req.valid.params.provider, { code: s(req.query.code), state: s(req.query.state), error: s(req.query.error) }));
  });
  router.use(requireAuthConfigured, requireDb, requireAuth, requireFeature('integrations'));
  router.get('/', async (req, res) => res.json(await integ.integrationStatus(req.user)));
  router.get('/:provider/start', provider, async (req, res) => res.json({ url: integ.startUrl(req.user, req.valid.params.provider) }));
  router.post('/:provider/finish', provider, validate({ body: z.object({ code: z.string().min(1).max(2000), state: z.string().min(1).max(2000) }) }), track('integration_connect'),
    async (req, res) => res.json(await integ.finishConnect(req.user, req.valid.params.provider, req.valid.body)));
  router.delete('/:provider', provider, async (req, res) => { await integ.disconnect(req.user, req.valid.params.provider); res.status(204).end(); });

  router.post('/google/calendar', createAiLimiter(), validate({ body: z.object({ chatId: objectId, messageId: objectId }) }), track('google_calendar'), async (req, res) => {
    await integ.assertConnected(req.user, 'google');
    const { event } = await eventFromMessage(req.user, req.valid.body.chatId, req.valid.body.messageId);
    if (!event) return res.status(400).json({ error: { code: 'no_event', message: 'No dated event was found in that reply' } });
    res.json({ event, ...(await integ.addCalendarEvent(req.user, event)) });
  });

  router.post('/google/gmail-draft', validate({ body: z.object({
    to: z.string().trim().max(254).default(''), subject: z.string().trim().max(200).optional(), body: z.string().max(50_000).optional(),
    chatId: objectId.optional(), messageId: objectId.optional(),
  }) }), track('gmail_draft'), async (req, res) => {
    let { subject, body } = req.valid.body;
    const { chatId, messageId, to } = req.valid.body;
    if (messageId) {
      if (!chatId) return res.status(400).json({ error: { code: 'chat_required', message: 'Send the chatId with the messageId' } });
      const chat = await loadChat(req.user, chatId);
      const m = await Message.findOne({ _id: messageId, conversation: chat._id }).lean();
      if (!m) return res.status(404).json({ error: { code: 'message_not_found', message: 'That message does not exist' } });
      body ??= m.content;
      subject ??= chat.title;
    }
    if (!body?.trim()) return res.status(400).json({ error: { code: 'no_body', message: 'Nothing to put in the email' } });
    res.json(await integ.gmailDraft(req.user, { to, subject: subject || 'From Lumen', body }));
  });

  router.get('/google/drive', search, async (req, res) => res.json({ files: await integ.driveFiles(req.user, req.valid.query) }));
  router.get('/notion/pages', search, async (req, res) => res.json({ pages: await integ.notionPages(req.user, req.valid.query) }));
  router.post('/import', validate({ body: z.object({ provider: z.enum(['google', 'notion']), id: z.string().trim().min(5).max(100).regex(/^[\w-]+$/) }) }),
    track('integration_import'), async (req, res) => res.status(201).json({ item: await integ.importToKnowledge(req.user, req.valid.body) }));
  return router;
}
