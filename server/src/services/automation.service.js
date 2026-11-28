// Phase R: automations.
//   Scheduled prompts: "every morning at 8, a news summary in Bengali", "every Sunday, plan my
//     week". At the time, the prompt is sent in its own chat (like any message: it uses the daily
//     limit), with today's real headlines from Google News when asked, and the person is notified.
//   Workflows: a chain of steps, e.g. a PDF → summary → quiz → a Discord post. Started by hand or
//     on a schedule; each run shows every step's progress and result.
import { config } from '../config.js';
import { nextMidnight } from '../dates.js';
import { HttpError } from '../errors.js';
import { getProvider } from '../ai/provider.js';
import { Conversation, Job, ScheduledPrompt, User, Workflow, WorkflowRun } from '../models/index.js';
import { scheduleJob, cancelJobs } from './jobs.service.js';
import { notify } from './notification.service.js';
import { headlines, headlinesText } from './news.service.js';
import { track } from './background.js';
import './jobKinds.js';

const DAY_MS = 86_400_000;
const clip = (t, n) => { const s = String(t ?? '').trim(); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };
const WEEKDAY = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
const weekdayIn = (date) => WEEKDAY[new Intl.DateTimeFormat('en-US', { timeZone: config.timeZone, weekday: 'short' }).format(date)];

// The next time a repeat rule fires after `now` (in the app's time zone).
export function nextRunAt(repeat, now = new Date()) {
  const today = nextMidnight(now, config.timeZone).getTime() - DAY_MS;
  for (let d = 0; d <= 8; d++) {
    const start = today + d * DAY_MS;
    const at = new Date(start + ((repeat.hour ?? 8) * 60 + (repeat.minute ?? 0)) * 60_000);
    const dow = weekdayIn(new Date(start + 12 * 3600_000));
    const ok = repeat.every === 'day' || (repeat.every === 'weekdays' && dow >= 1 && dow <= 5) || (repeat.every === 'week' && (repeat.days ?? []).includes(dow));
    if (ok && at > new Date(now.getTime() + 30_000)) return at;
  }
  return null;
}

// ---------------------------------------------------------------------------------------------
// Scheduled prompts

const MAX_SCHEDULES = 10;
const serializeSchedule = (s) => ({
  id: String(s._id), title: s.title, prompt: s.prompt, repeat: s.repeat, news: s.news, chatId: s.chat ? String(s.chat) : null,
  enabled: s.enabled, nextRunAt: s.nextRunAt, lastRunAt: s.lastRunAt, lastStatus: s.lastStatus,
});

async function book(s) {
  await cancelJobs({ uniqueKey: `sched:${s._id}` });
  s.nextRunAt = s.enabled ? nextRunAt(s.repeat) : null;
  if (s.nextRunAt) await scheduleJob('scheduled-prompt', s.nextRunAt, { id: String(s._id) }, { user: s.user, uniqueKey: `sched:${s._id}` });
}

export async function listSchedules(user) {
  return (await ScheduledPrompt.find({ user: user._id }).sort({ createdAt: 1 }).lean()).map(serializeSchedule);
}

export async function createSchedule(user, body) {
  if (await ScheduledPrompt.countDocuments({ user: user._id }) >= MAX_SCHEDULES) throw new HttpError(409, 'too_many', `Up to ${MAX_SCHEDULES} scheduled prompts`);
  if (body.repeat?.every === 'week' && !body.repeat.days?.length) throw new HttpError(400, 'no_days', 'Pick at least one day');
  const s = new ScheduledPrompt({ user: user._id, ...body });
  await book(s);
  await s.save();
  return serializeSchedule(s);
}

export async function updateSchedule(user, id, patch) {
  const s = await ScheduledPrompt.findOne({ _id: id, user: user._id });
  if (!s) throw new HttpError(404, 'schedule_not_found', 'That scheduled prompt does not exist');
  for (const k of ['title', 'prompt', 'repeat', 'news', 'enabled']) if (patch[k] !== undefined) s[k] = patch[k];
  if (s.repeat?.every === 'week' && !s.repeat.days?.length) throw new HttpError(400, 'no_days', 'Pick at least one day');
  await book(s);
  await s.save();
  return serializeSchedule(s);
}

export async function removeSchedule(user, id) {
  const s = await ScheduledPrompt.findOneAndDelete({ _id: id, user: user._id });
  if (!s) throw new HttpError(404, 'schedule_not_found', 'That scheduled prompt does not exist');
  await cancelJobs({ uniqueKey: `sched:${id}` });
}

// Runs one scheduled prompt now (the timed job, or "Run now"). The timed job books the next run.
export async function runSchedule(id, { manual = false } = {}) {
  const s = await ScheduledPrompt.findById(id);
  if (!s || (!s.enabled && !manual)) return null;
  const user = await User.findById(s.user);
  if (!user || user.disabledAt) return null;
  let status;
  try {
    let chat = s.chat && await Conversation.findOne({ _id: s.chat, owner: user._id, deletedAt: null });
    if (!chat) {
      chat = await Conversation.create({ owner: user._id, title: clip(`⏰ ${s.title}`, 80), titleSource: 'user', lastMessageAt: new Date() });
      s.chat = chat._id;
    }
    let content = s.prompt;
    if (s.news) {
      const items = await headlines({ language: s.news.language, topic: s.news.topic, limit: 12 });
      content = `${s.prompt}\n\nToday's headlines (Google News${s.news.topic ? `, “${s.news.topic}”` : ''}):\n${headlinesText(items) || '(none found)'}`;
    }
    const { sendMessage } = await import('./reply.service.js');
    const { reply } = await sendMessage(user, chat._id, content.slice(0, 7900));
    if (reply?.status === 'complete') {
      status = 'ok';
      await notify(user, { kind: 'automation', title: `⏰ ${clip(s.title, 80)}`, body: clip(reply.content.replace(/[#*_`>]/g, ''), 200), url: `/?chat=${chat._id}` });
    } else status = `failed: ${reply?.error?.message ?? 'no reply'}`;
  } catch (err) {
    status = `skipped: ${clip(err.message, 150)}`;
  }
  s.lastRunAt = new Date();
  s.lastStatus = status;
  if (!manual) await book(s);
  await s.save();
  return serializeSchedule(s);
}

export async function runScheduleNow(user, id) {
  if (!(await ScheduledPrompt.exists({ _id: id, user: user._id }))) throw new HttpError(404, 'schedule_not_found', 'That scheduled prompt does not exist');
  return runSchedule(id, { manual: true });
}

// ---------------------------------------------------------------------------------------------
// Workflows

const SOURCE_STEPS = ['from_chat', 'from_document', 'from_url', 'from_text'];

function checkSteps(steps) {
  if (!SOURCE_STEPS.includes(steps[0]?.type)) throw new HttpError(400, 'bad_workflow', 'A workflow starts with one "Start from …" step');
  if (steps.slice(1).some((s) => SOURCE_STEPS.includes(s.type))) throw new HttpError(400, 'bad_workflow', 'Only the first step can be a "Start from …" step');
  for (const s of steps) {
    const c = s.config ?? {};
    if (s.type === 'from_chat' && !/^[a-f\d]{24}$/.test(c.chatId ?? '')) throw new HttpError(400, 'bad_workflow', 'Pick the chat to start from');
    if (s.type === 'from_document' && !/^[a-f\d]{24}$/.test(c.documentId ?? '')) throw new HttpError(400, 'bad_workflow', 'Pick the file to start from');
    if (s.type === 'from_url' && !/^https?:\/\//.test(c.url ?? '')) throw new HttpError(400, 'bad_workflow', 'Give the web page address');
    if (s.type === 'from_text' && !String(c.text ?? '').trim()) throw new HttpError(400, 'bad_workflow', 'Write the text to start from');
    if (s.type === 'translate' && !c.language) throw new HttpError(400, 'bad_workflow', 'Pick the language to translate into');
    if (s.type === 'rewrite' && !String(c.instruction ?? '').trim()) throw new HttpError(400, 'bad_workflow', 'Write how to rewrite it');
    if (s.type === 'send_webhook' && !/^[a-f\d]{24}$/.test(c.webhookId ?? '')) throw new HttpError(400, 'bad_workflow', 'Pick the Discord / Slack webhook');
  }
}

const serializeWorkflow = (w) => ({ id: String(w._id), name: w.name, steps: w.steps.map(({ type, config: c }) => ({ type, config: c ?? {} })), repeat: w.repeat, nextRunAt: w.nextRunAt, createdAt: w.createdAt });
const serializeRun = (r) => ({ id: String(r._id), workflowId: String(r.workflow), name: r.name, status: r.status, steps: r.steps.map(({ type, status, output, link, error }) => ({ type, status, output, link, error })), createdAt: r.createdAt, finishedAt: r.finishedAt });

async function bookWorkflow(w) {
  await cancelJobs({ uniqueKey: `wf:${w._id}` });
  w.nextRunAt = w.repeat ? nextRunAt(w.repeat) : null;
  if (w.nextRunAt) await scheduleJob('workflow-run', w.nextRunAt, { id: String(w._id) }, { user: w.user, uniqueKey: `wf:${w._id}` });
}

export async function listWorkflows(user) {
  return (await Workflow.find({ user: user._id }).sort({ createdAt: -1 }).lean()).map(serializeWorkflow);
}

export async function saveWorkflow(user, id, { name, steps, repeat = null }) {
  checkSteps(steps);
  if (!id && await Workflow.countDocuments({ user: user._id }) >= 20) throw new HttpError(409, 'too_many', 'Up to 20 workflows');
  const w = id ? await Workflow.findOne({ _id: id, user: user._id }) : new Workflow({ user: user._id });
  if (!w) throw new HttpError(404, 'workflow_not_found', 'That workflow does not exist');
  Object.assign(w, { name, steps, repeat });
  await bookWorkflow(w);
  await w.save();
  return serializeWorkflow(w);
}

export async function removeWorkflow(user, id) {
  const w = await Workflow.findOneAndDelete({ _id: id, user: user._id });
  if (!w) throw new HttpError(404, 'workflow_not_found', 'That workflow does not exist');
  await cancelJobs({ uniqueKey: `wf:${id}` });
}

export async function startWorkflow(user, id, { wait = false } = {}) {
  const w = await Workflow.findOne({ _id: id, user: user._id });
  if (!w) throw new HttpError(404, 'workflow_not_found', 'That workflow does not exist');
  if (await WorkflowRun.countDocuments({ user: user._id, createdAt: { $gte: new Date(Date.now() - DAY_MS) } }) >= 20) throw new HttpError(429, 'too_many_runs', 'Up to 20 workflow runs a day');
  const run = await WorkflowRun.create({ user: user._id, workflow: w._id, name: w.name, status: 'queued', steps: w.steps.map((s) => ({ type: s.type, status: 'waiting' })) });
  const job = executeWorkflow(user, w, run._id);
  if (wait) await job; else track(job, 'Workflow run');
  return serializeRun(run);
}

async function aiText(user, system, prompt) {
  const r = await getProvider().streamChat({ user, fast: true, maxOutputTokens: 2000, system, turns: [{ role: 'user', text: prompt }] });
  return r.text.trim();
}

async function executeWorkflow(user, w, runId) {
  const set = (patch) => WorkflowRun.updateOne({ _id: runId }, { $set: patch });
  await set({ status: 'running' });
  let text = '';
  let source = null; // for the learning makers: the chat or file itself while the text is unchanged
  let failed = false;
  for (const [i, step] of w.steps.entries()) {
    const c = step.config ?? {};
    if (failed) { await set({ [`steps.${i}.status`]: 'skipped' }); continue; }
    await set({ [`steps.${i}.status`]: 'running' });
    let output = ''; let link = '';
    try {
      switch (step.type) {
        case 'from_chat': {
          const { loadChat, activePath } = await import('./chat.service.js');
          const chat = await loadChat(user, c.chatId);
          text = (await activePath(chat)).filter((m) => m.content && m.status !== 'error').map((m) => `${m.role === 'user' ? 'Q' : 'A'}: ${m.content}`).join('\n\n').slice(-30_000);
          if (!text) throw new Error('That chat has no messages yet');
          source = { chatId: c.chatId };
          output = `Chat “${chat.title}”: ${text.length} characters`;
          break;
        }
        case 'from_document': {
          const { getDocument } = await import('./document.service.js');
          const { DocumentChunk } = await import('../models/index.js');
          const doc = await getDocument(user, c.documentId);
          if (doc.status !== 'ready') throw new Error('The file is still being read');
          text = (await DocumentChunk.find({ document: doc.id }, { text: 1 }).sort({ index: 1 }).lean()).map((x) => x.text).join('\n').slice(0, 30_000);
          source = { documentId: c.documentId };
          output = `File “${doc.name}”: ${text.length} characters`;
          break;
        }
        case 'from_url': {
          const { readPage } = await import('./brain.service.js');
          const page = await readPage(c.url);
          text = page.text; source = { text, name: page.title || c.url };
          output = `${page.title || c.url}: ${text.length} characters`;
          break;
        }
        case 'from_text':
          text = String(c.text).slice(0, 30_000); source = { text, name: w.name };
          output = `${text.length} characters`;
          break;
        case 'summarize':
          text = await aiText(user, 'You summarise clearly and faithfully. Use the language of the material.', `Summarise this in ${Math.min(Math.max(Number(c.points) || 6, 3), 12)} short bullet points:\n\n${text}`);
          source = { text, name: w.name }; output = text; break;
        case 'translate':
          text = await aiText(user, 'You translate faithfully, keeping formatting.', `Translate into ${c.language}. Reply with the translation only.\n\n${text}`);
          source = { text, name: w.name }; output = text; break;
        case 'rewrite':
          text = await aiText(user, 'You rewrite text as asked, keeping the facts.', `${c.instruction}\n\nTEXT:\n${text}`);
          source = { text, name: w.name }; output = text; break;
        case 'extract_actions':
          text = await aiText(user, 'You pull out concrete action items. Use the language of the material.', `List the action items in this as "- [ ] task (who, when if given)". If there are none, say "No action items."\n\n${text}`);
          source = { text, name: w.name }; output = text; break;
        case 'make_notes': case 'make_flashcards': case 'make_quiz': {
          const learn = await import('./learning.service.js');
          const from = source?.chatId || source?.documentId ? source : { text, name: w.name };
          if (step.type === 'make_notes') { const n = await learn.makeNotes(user, from); output = `Notes: ${n.title}`; link = `/learn?tab=notes&open=${n.id}`; }
          if (step.type === 'make_flashcards') { const d = await learn.makeDeck(user, from, Math.min(Math.max(Number(c.count) || 10, 3), 30)); output = `Flashcards: ${d.title}`; link = `/learn?tab=decks&open=${d.id}`; }
          if (step.type === 'make_quiz') { const q = await learn.makeQuiz(user, from, { count: Math.min(Math.max(Number(c.count) || 5, 3), 15) }); output = `Quiz: ${q.title}`; link = `/learn?tab=quizzes&open=${q.id}`; }
          break;
        }
        case 'save_to_knowledge': {
          const { addKnowledge } = await import('./brain.service.js');
          const item = await addKnowledge(user, { kind: 'note', title: clip(c.title || w.name, 118), text: text.slice(0, 7990), tags: ['workflow'] });
          output = `Saved “${item.title}”`; link = '/brain?tab=knowledge';
          break;
        }
        case 'notify':
          await notify(user, { kind: 'automation', title: `⚙️ ${clip(w.name, 80)} is done`, body: clip(text.replace(/[#*_`>]/g, ''), 200), url: `/automations?tab=workflows&run=${runId}` });
          output = 'Notification sent'; break;
        case 'send_webhook': {
          const { postToWebhook } = await import('./developer.service.js');
          output = `Posted: ${await postToWebhook(user, c.webhookId, `⚙️ ${w.name}`, text.slice(0, 3500))}`;
          break;
        }
        case 'gmail_draft': {
          const { gmailDraft } = await import('./integrations.service.js');
          const d = await gmailDraft(user, { to: c.to ?? '', subject: c.subject || w.name, body: text });
          output = 'Saved as a Gmail draft (not sent)'; link = d.link;
          break;
        }
        default: throw new Error('Unknown step');
      }
      await set({ [`steps.${i}`]: { type: step.type, status: 'done', output: clip(output, 2000), link, error: '' } });
    } catch (err) {
      failed = true;
      await set({ [`steps.${i}`]: { type: step.type, status: 'failed', output: '', link: '', error: clip(err.message, 300) } });
    }
  }
  await set({ status: failed ? 'failed' : 'done', finishedAt: new Date() });
}

export async function listRuns(user, { workflowId } = {}) {
  return (await WorkflowRun.find({ user: user._id, ...(workflowId && { workflow: workflowId }) }).sort({ createdAt: -1 }).limit(30).lean()).map(serializeRun);
}
export async function getRun(user, id) {
  const r = await WorkflowRun.findOne({ _id: id, user: user._id }).lean();
  if (!r) throw new HttpError(404, 'run_not_found', 'That run does not exist');
  return serializeRun(r);
}

// The timed job for a workflow with a repeat rule: run it, then book the next one.
export async function runScheduledWorkflow(id) {
  const w = await Workflow.findById(id);
  if (!w) return;
  const user = await User.findById(w.user);
  if (user && !user.disabledAt) await startWorkflow(user, id, { wait: true }).catch((err) => console.warn(`Workflow ${id}: ${err.message}`));
  await bookWorkflow(w);
  await w.save();
}

export async function removeAutomationData(userId) {
  const [s, w] = await Promise.all([ScheduledPrompt.find({ user: userId }, { _id: 1 }).lean(), Workflow.find({ user: userId }, { _id: 1 }).lean()]);
  await Job.updateMany({ uniqueKey: { $in: [...s.map((x) => `sched:${x._id}`), ...w.map((x) => `wf:${x._id}`)] }, status: 'pending' }, { $set: { status: 'cancelled' } });
  await Promise.all([ScheduledPrompt.deleteMany({ user: userId }), Workflow.deleteMany({ user: userId }), WorkflowRun.deleteMany({ user: userId })]);
}
