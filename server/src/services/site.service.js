// Site-wide switches an admin controls: feature flags (all / admins / some people / off),
// the announcement banner, and maintenance mode. Read on every request, so cached for a few seconds.
import crypto from 'node:crypto';
import { HttpError } from '../errors.js';
import { SiteSettings } from '../models/index.js';

// Every switchable feature, with who has it when no admin has changed it. Later phases add theirs.
export const FEATURES = {
  push_notifications: { label: 'Push notifications (installable app)', default: 'all' },
  own_ai_key: { label: 'Bring your own Gemini key', default: 'all' },
  translate: { label: 'Translate a reply', default: 'all' },
  calendar: { label: 'Add a reply to a calendar', default: 'all' },
  documents: { label: 'Chat with your PDF', default: 'all' },
  rooms: { label: 'Group rooms', default: 'all' },
  voice: { label: 'Voice input and read-aloud', default: 'all' },
  share_links: { label: 'Public share links', default: 'all' },
  temporary_chats: { label: 'Temporary chats', default: 'all' },
  threads: { label: 'Side threads', default: 'all' },
  rewrite: { label: 'Rewrite chips and complexity slider', default: 'all' },
  prompt_coach: { label: 'Improve my question (prompt coach)', default: 'all' },
  images: { label: 'Send images in chat', default: 'all' },
  web_search: { label: 'Search the web (Google if the key allows, else Wikipedia)', default: 'all' },
  web_links: { label: 'Read web pages linked in a message', default: 'all' },
  youtube: { label: 'Watch YouTube links in a message', default: 'all' },
  canvas: { label: 'Canvas (edit long replies and code beside the chat)', default: 'all' },
  live_cards: { label: 'Live data cards (weather, currency, cricket)', default: 'all' },
  run_code: { label: 'Run JavaScript and Python in the browser', default: 'all' },
  fact_check: { label: 'Fact check a reply with a second model', default: 'all' },
  script_toggle: { label: 'Switch a reply between Bangla/Devanagari and Roman letters', default: 'all' },
  explain_parents: { label: '"Explain to my parents" (simple Bengali/Hindi, WhatsApp-ready)', default: 'all' },
  hands_free: { label: 'Hands-free voice conversation', default: 'all' },
  chat_modes: { label: 'Chat modes (study, exam, debate, roleplay, story, recipe, ...)', default: 'all' },
  devils_advocate: { label: 'Devil\'s advocate toggle', default: 'all' },
  persona_duel: { label: 'Persona duel (two answers side by side)', default: 'all' },
  persona_sharing: { label: 'Share personas by link', default: 'all' },
  seasonal_themes: { label: 'Seasonal themes (festivals)', default: 'all' },
  smart_starters: { label: 'Suggested prompts from my own use', default: 'all' },
  two_factor: { label: 'Two-factor sign-in (authenticator app)', default: 'all' },
  passkeys: { label: 'Passkeys', default: 'all' },
  guardian_accounts: { label: 'Parent / teacher managed accounts', default: 'all' },
  report_reply: { label: 'Report a reply', default: 'all' },
  earn_messages: { label: 'Earn messages (feedback, room invites, referrals)', default: 'all' },
  send_at_reset: { label: 'Queue a question until the limit resets', default: 'all' },
  low_quota_mode: { label: 'Low-quota mode', default: 'all' },
  room_controls: { label: 'Room host controls (when the AI answers, AI limit, templates)', default: 'all' },
  catch_up: { label: 'Rooms: Catch me up', default: 'all' },
  decision_helper: { label: 'Rooms: decision helper with a poll', default: 'all' },
  room_todos: { label: 'Rooms: shared to-do list', default: 'all' },
  room_recap: { label: 'Rooms: end-of-day recap', default: 'all' },
  anonymous_questions: { label: 'Rooms: anonymous questions', default: 'all' },
  room_translation: { label: 'Rooms: read the room in my language', default: 'all' },
  bill_splitter: { label: 'Rooms: bill splitter', default: 'all' },
  story_voting: { label: 'Rooms: vote on story choices', default: 'all' },
  memory_timeline: { label: 'Memory timeline', default: 'all' },
  future_messages: { label: 'Messages for later ("message me on Friday")', default: 'all' },
  letters: { label: '"Future you" letters', default: 'all' },
  daily_digest: { label: 'Daily digest', default: 'all' },
  mood_journal: { label: 'Private mood journal', default: 'all' },
  prompt_gallery: { label: 'Community prompt gallery', default: 'all' },
  badges: { label: 'Achievement badges', default: 'all' },
  feature_board: { label: 'Feature-idea board', default: 'all' },
  whats_new: { label: "What’s new popup", default: "all" },
  developer_api: { label: 'Personal API keys and the /api/v1 API', default: 'all' },
  webhooks: { label: 'Discord / Slack webhooks', default: 'all' },
  telegram_bridge: { label: 'Chat from Telegram (needs the bot token)', default: 'all' },
  whatsapp_bridge: { label: 'Chat from WhatsApp (needs the Cloud API keys)', default: 'all' },
  learning: { label: 'Learn: notes, flashcards, quizzes, vocabulary, solution check, Pomodoro', default: 'all' },
  brain_search: { label: 'Ask my past chats (search by meaning)', default: 'all' },
  asked_before: { label: '"You asked this before"', default: 'all' },
  related_chats: { label: 'Related chats', default: 'all' },
  knowledge_base: { label: 'Personal knowledge base (used in answers)', default: 'all' },
  smart_folders: { label: 'Smart folders and tag colours', default: 'all' },
  // Phase R
  scheduled_prompts: { label: 'Scheduled prompts', default: 'all' },
  workflows: { label: 'Workflows', default: 'all' },
  agent_mode: { label: 'Agent mode (multi-step tasks)', default: 'all' },
  mcp: { label: 'MCP servers (power users)', default: 'all' },
  integrations: { label: 'Google and Notion connections', default: 'all' },
  // Phase S
  live_mode: { label: 'Live camera, screen and voice', default: 'all' },
  recorder: { label: 'Lecture and meeting recorder', default: 'all' },
  podcasts: { label: 'Two-voice podcasts from a PDF or chat', default: 'all' },
  video_summary: { label: 'Video summaries with timestamps', default: 'all' },
  image_studio: { label: 'Make and edit pictures (own key)', default: 'all' },
  sketch_pad: { label: 'Sketch pad', default: 'all' },
  // Phase T
  form_helper: { label: 'Government form helper (photo)', default: 'all' },
  scheme_finder: { label: 'Scheme finder', default: 'all' },
  letter_writer: { label: 'Official letters and RTI', default: 'all' },
  india_calendar: { label: 'Festival and exam calendar', default: 'all' },
  farmer_mode: { label: 'Farmer mode', default: 'all' },
  low_data: { label: 'Low-data mode', default: 'all' },
  // Phase U
  expenses: { label: 'Expense tracker', default: 'all' },
  habits: { label: 'Habit tracker', default: 'all' },
  trips: { label: 'Trip planner', default: 'all' },
  gifts: { label: 'Gift helper', default: 'all' },
  medicines: { label: 'Medicine reminders', default: 'all' },
  // Phase V
  games: { label: 'Room games', default: 'all' },
  daily_challenge: { label: 'Daily challenge', default: 'all' },
  // Phase W
  kids_mode: { label: 'Kids mode (parent PIN)', default: 'all' },
  bedtime_stories: { label: 'Bedtime stories', default: 'all' },
  simple_mode: { label: 'Simple mode (for elders)', default: 'all' },
  exam_day: { label: 'Exam-day mode', default: 'all' },
  // Phase X
  widgets: { label: 'Website chat widgets', default: 'all' },
  pro_plan: { label: 'Pro plan (Razorpay, test mode)', default: 'all' },
  school_plan: { label: 'School plan: classes and reports', default: 'all' },
  creator_personas: { label: 'Creator persona gallery', default: 'all' },
};

const CACHE_MS = 5000;
let cached = null;
let cachedAt = 0;

export async function getSite() {
  if (cached && Date.now() - cachedAt < CACHE_MS) return cached;
  const doc = await SiteSettings.findOneAndUpdate({ key: 'site' }, { $setOnInsert: { key: 'site' } }, { upsert: true, returnDocument: 'after' }).lean();
  cached = doc;
  cachedAt = Date.now();
  return doc;
}
export function __resetSiteCache() { cached = null; }

const flagOf = (site, key) => {
  const raw = site.flags instanceof Map ? site.flags.get(key) : site.flags?.[key];
  return raw ?? { mode: FEATURES[key]?.default ?? 'off', users: [], percent: 0 };
};

// Stable 0–99 bucket per person and feature, so a 20% rollout always means the same 20%.
const bucket = (userId, key) => crypto.createHash('sha256').update(`${key}:${userId}`).digest().readUInt16BE(0) % 100;

export function enabledFor(site, user, key) {
  if (!FEATURES[key]) return false;
  const f = flagOf(site, key);
  if (f.mode === 'all') return true;
  if (f.mode === 'off' || !user) return false;
  if (user.role === 'admin') return true;
  if (f.mode === 'admins') return false;
  const id = String(user._id ?? user.id);
  return (f.users ?? []).some((u) => String(u) === id) || bucket(id, key) < (f.percent ?? 0);
}

export async function isEnabled(user, key) {
  return enabledFor(await getSite(), user, key);
}

// Middleware: refuses a route whose feature is switched off for this person (use after requireAuth).
export const requireFeature = (key) => async (req, _res, next) => {
  if (!(await isEnabled(req.user, key))) throw new HttpError(403, 'feature_off', 'This feature is not available right now');
  next();
};

// What the app needs at start: banner, maintenance notice, and which features this person has.
export async function publicSite(user) {
  const site = await getSite();
  return {
    maintenance: { on: site.maintenance?.on ?? false, message: site.maintenance?.message ?? '' },
    announcement: site.announcement?.text ? site.announcement : null,
    features: Object.fromEntries(Object.keys(FEATURES).map((k) => [k, enabledFor(site, user, k)])),
    // Phase Z2: the app's name, colour and logo (white-labelling).
    branding: (await import('./runtime.service.js')).branding(),
  };
}

export async function adminSite() {
  const site = await getSite();
  return {
    maintenance: site.maintenance,
    announcement: site.announcement,
    flags: Object.entries(FEATURES).map(([key, f]) => {
      const flag = flagOf(site, key);
      return { key, label: f.label, mode: flag.mode, users: (flag.users ?? []).map(String), percent: flag.percent ?? 0 };
    }),
    updatedAt: site.updatedAt,
  };
}

export async function updateSite({ maintenance, announcement, flags }) {
  const $set = {};
  const $inc = {};
  if (maintenance) {
    if (maintenance.on !== undefined) $set['maintenance.on'] = maintenance.on;
    if (maintenance.message !== undefined) $set['maintenance.message'] = maintenance.message;
  }
  if (announcement) {
    if (announcement.text !== undefined) { $set['announcement.text'] = announcement.text; $inc['announcement.version'] = 1; }
    if (announcement.level !== undefined) $set['announcement.level'] = announcement.level;
  }
  for (const [key, flag] of Object.entries(flags ?? {})) {
    if (!FEATURES[key]) throw new HttpError(400, 'unknown_feature', `No feature called ${key}`);
    $set[`flags.${key}`] = { mode: flag.mode, users: flag.users ?? [], percent: flag.percent ?? 0 };
  }
  await SiteSettings.updateOne({ key: 'site' }, { $set, ...(Object.keys($inc).length && { $inc }) }, { upsert: true, runValidators: true });
  __resetSiteCache();
  return adminSite();
}
