// Phase R: automations and agents. Scheduled prompts, workflows (and their runs), agent runs,
// the person's own MCP servers, and Google / Notion connections.
import mongoose from 'mongoose';

const { ObjectId, Mixed } = mongoose.Schema.Types;

// When something repeats: every day, on weekdays, or on chosen days of the week, at a time (IST).
const repeatSchema = new mongoose.Schema({
  every: { type: String, enum: ['day', 'weekdays', 'week'], default: 'day' },
  days: { type: [Number], default: [] }, // 0 = Sunday … 6 = Saturday (for 'week')
  hour: { type: Number, min: 0, max: 23, default: 8 },
  minute: { type: Number, min: 0, max: 59, default: 0 },
}, { _id: false });

// "Every morning at 8, give me a news summary in Bengali."
const scheduledPromptSchema = new mongoose.Schema({
  user: { type: ObjectId, ref: 'User', required: true, index: true },
  title: { type: String, trim: true, minlength: 1, maxlength: 80, required: true },
  prompt: { type: String, trim: true, minlength: 3, maxlength: 2000, required: true },
  repeat: { type: repeatSchema, default: () => ({}) },
  // Real headlines to work from (Google News RSS), e.g. { language: 'bn', topic: 'cricket' }.
  news: { type: new mongoose.Schema({ language: { type: String, enum: ['en', 'bn', 'hi'], default: 'en' }, topic: { type: String, maxlength: 60, default: '' } }, { _id: false }), default: null },
  chat: { type: ObjectId, ref: 'Conversation', default: null }, // where the answers go (created on first run)
  enabled: { type: Boolean, default: true },
  nextRunAt: { type: Date, default: null },
  lastRunAt: { type: Date, default: null },
  lastStatus: { type: String, maxlength: 200, default: '' },
}, { timestamps: true });

export const WORKFLOW_STEPS = ['from_chat', 'from_document', 'from_url', 'from_text', 'summarize', 'translate', 'rewrite', 'extract_actions', 'make_notes', 'make_flashcards', 'make_quiz', 'save_to_knowledge', 'notify', 'send_webhook', 'gmail_draft'];
const stepSchema = new mongoose.Schema({
  type: { type: String, enum: WORKFLOW_STEPS, required: true },
  config: { type: Mixed, default: {} },
}, { _id: false });
const workflowSchema = new mongoose.Schema({
  user: { type: ObjectId, ref: 'User', required: true, index: true },
  name: { type: String, trim: true, minlength: 1, maxlength: 80, required: true },
  steps: { type: [stepSchema], validate: (v) => v.length >= 2 && v.length <= 8 },
  repeat: { type: repeatSchema, default: null }, // optional: run on a schedule too
  nextRunAt: { type: Date, default: null },
}, { timestamps: true });

const runStepSchema = new mongoose.Schema({
  type: { type: String, required: true },
  status: { type: String, enum: ['waiting', 'running', 'done', 'failed', 'skipped'], default: 'waiting' },
  output: { type: String, maxlength: 2000, default: '' }, // a short preview
  link: { type: String, maxlength: 300, default: '' }, // e.g. /learn?tab=quizzes&open=<id>
  error: { type: String, maxlength: 300, default: '' },
}, { _id: false });
const workflowRunSchema = new mongoose.Schema({
  user: { type: ObjectId, ref: 'User', required: true },
  workflow: { type: ObjectId, ref: 'Workflow', required: true },
  name: { type: String, maxlength: 80, default: '' },
  status: { type: String, enum: ['queued', 'running', 'done', 'failed'], default: 'queued' },
  steps: { type: [runStepSchema], default: [] },
  finishedAt: { type: Date, default: null },
}, { timestamps: true });
workflowRunSchema.index({ user: 1, createdAt: -1 });
workflowRunSchema.index({ createdAt: 1 }, { expireAfterSeconds: 60 * 86_400 });

// Agent mode: a goal, the plan the AI made, each step's progress, and the final answer.
const agentStepSchema = new mongoose.Schema({
  title: { type: String, maxlength: 200, default: '' },
  tool: { type: String, maxlength: 120, required: true },
  input: { type: Mixed, default: {} },
  status: { type: String, enum: ['waiting', 'running', 'done', 'failed'], default: 'waiting' },
  output: { type: String, maxlength: 4000, default: '' },
  error: { type: String, maxlength: 300, default: '' },
}, { _id: false });
const agentRunSchema = new mongoose.Schema({
  user: { type: ObjectId, ref: 'User', required: true },
  goal: { type: String, maxlength: 2000, required: true },
  status: { type: String, enum: ['planning', 'running', 'writing', 'done', 'failed', 'stopped'], default: 'planning' },
  steps: { type: [agentStepSchema], default: [] },
  answer: { type: String, maxlength: 20_000, default: '' },
  error: { type: String, maxlength: 300, default: '' },
  chat: { type: ObjectId, ref: 'Conversation', default: null }, // where it was saved, if saved
}, { timestamps: true });
agentRunSchema.index({ user: 1, createdAt: -1 });
agentRunSchema.index({ createdAt: 1 }, { expireAfterSeconds: 60 * 86_400 });

// A remote MCP server the person added (Streamable HTTP). Its token is stored encrypted.
const mcpServerSchema = new mongoose.Schema({
  user: { type: ObjectId, ref: 'User', required: true, index: true },
  name: { type: String, trim: true, minlength: 1, maxlength: 60, required: true },
  url: { type: String, trim: true, maxlength: 500, required: true },
  tokenCipher: { type: String, default: '' },
  tools: { type: [new mongoose.Schema({ name: String, description: String, inputSchema: Mixed }, { _id: false })], default: [] },
  enabled: { type: Boolean, default: true },
  lastCheckedAt: { type: Date, default: null },
  lastStatus: { type: String, maxlength: 200, default: '' },
}, { timestamps: true });

// A connected Google or Notion account (tokens encrypted).
const integrationSchema = new mongoose.Schema({
  user: { type: ObjectId, ref: 'User', required: true },
  provider: { type: String, enum: ['google', 'notion'], required: true },
  account: { type: String, maxlength: 200, default: '' }, // email or workspace name, to show
  scopes: { type: [String], default: [] },
  accessCipher: { type: String, required: true },
  refreshCipher: { type: String, default: '' },
  expiresAt: { type: Date, default: null },
}, { timestamps: true });
integrationSchema.index({ user: 1, provider: 1 }, { unique: true });

export const ScheduledPrompt = mongoose.model('ScheduledPrompt', scheduledPromptSchema);
export const Workflow = mongoose.model('Workflow', workflowSchema);
export const WorkflowRun = mongoose.model('WorkflowRun', workflowRunSchema);
export const AgentRun = mongoose.model('AgentRun', agentRunSchema);
export const McpServer = mongoose.model('McpServer', mcpServerSchema);
export const Integration = mongoose.model('Integration', integrationSchema);
