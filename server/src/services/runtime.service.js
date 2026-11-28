// Phase Z2: settings admins change from the dashboard without a redeploy. Stored on the site document
// (SiteSettings.runtime) and applied onto the in-memory config: at start-up, after every admin change,
// and every minute (so several server instances agree). An empty value means "use the .env default".
//   prompt     { houseRules }                         extra rules added to every chat's system prompt
//   models     { chat, fast, fallbacks[] }            Gemini model ids, in the order tried
//   limits     { daily, aiPerMinute }                 free daily messages; AI requests per minute
//   plans      { proDaily, schoolDaily, proPricePaise, schoolSeatPaise, periodDays }
//   personas   [ { key, name, emoji, tone, category, description, instructions } ]  built-in personas
//   branding   { appName, color, logo }               shown in the app and the website widget
//   legal      { ownerName, contactEmail }            filled into the legal pages and emails
//   pages      { privacy: { title, body, updatedAt }, terms: { … } }
//   emails     { welcome | verify | reset | loginAlert | deletion: { subject, body } }
//   moderation { blockedWords[], action: 'mask' | 'block', spamPerMinute, repeatLimit }
import { config } from '../config.js';
import { HttpError } from '../errors.js';
import { SiteSettings, Upload } from '../models/index.js';
import { signedUrl } from '../uploadLinks.js';
import { BUILT_IN_PERSONAS } from './persona.service.js';
import { __resetSiteCache } from './site.service.js';
import { DEFAULT_EMAILS, DEFAULT_PAGES, fill } from '../data/legal.js';

// The .env values, kept so clearing an override goes back to them.
const ENV = {
  model: config.ai.gemini.model, fastModel: config.ai.gemini.fastModel, fallbacks: [...config.ai.gemini.fallbackModels],
  daily: config.dailyMessageLimit, aiPerMinute: config.rateLimit.aiPerMinute,
  proDaily: config.proDailyLimit, schoolDaily: config.schoolDailyLimit ?? config.proDailyLimit,
  proPricePaise: config.billing.proPricePaise, schoolSeatPaise: config.billing.schoolSeatPaise, periodDays: config.billing.periodDays,
  personas: BUILT_IN_PERSONAS.map((p) => ({ ...p })),
};
export const MODERATION_DEFAULTS = { blockedWords: [], action: 'mask', spamPerMinute: 8, repeatLimit: 3 };
let current = {};

export function applyRuntime(rt = {}) {
  current = rt ?? {};
  const m = current.models ?? {};
  config.ai.gemini.model = m.chat || ENV.model;
  config.ai.gemini.fastModel = m.fast || ENV.fastModel;
  config.ai.gemini.fallbackModels = m.fallbacks?.length ? [...m.fallbacks] : [...ENV.fallbacks];
  const l = current.limits ?? {};
  config.dailyMessageLimit = l.daily ?? ENV.daily;
  config.rateLimit.aiPerMinute = l.aiPerMinute ?? ENV.aiPerMinute;
  const p = current.plans ?? {};
  config.proDailyLimit = p.proDaily ?? ENV.proDaily;
  config.schoolDailyLimit = p.schoolDaily ?? ENV.schoolDaily;
  config.billing.proPricePaise = p.proPricePaise ?? ENV.proPricePaise;
  config.billing.schoolSeatPaise = p.schoolSeatPaise ?? ENV.schoolSeatPaise;
  config.billing.periodDays = p.periodDays ?? ENV.periodDays;
  config.ai.houseRules = current.prompt?.houseRules ?? '';
  // Built-in personas: the shared list is updated in place, so every reader sees the change.
  const personas = current.personas?.length ? current.personas : ENV.personas;
  BUILT_IN_PERSONAS.splice(0, BUILT_IN_PERSONAS.length, ...personas.map((x) => ({ ...x })));
}

export async function loadRuntime() {
  const doc = await SiteSettings.findOne({ key: 'site' }, { runtime: 1 }).lean();
  applyRuntime(doc?.runtime ?? {});
  return current;
}

export function __resetRuntime() { applyRuntime({}); }

const SECTIONS = ['prompt', 'models', 'limits', 'plans', 'personas', 'branding', 'legal', 'pages', 'emails', 'moderation'];

// Admin: one or more sections at a time; a section sent as null goes back to the defaults.
export async function updateRuntime(admin, patch, now = new Date()) {
  const $set = {};
  const $unset = {};
  for (const [section, value] of Object.entries(patch)) {
    if (!SECTIONS.includes(section)) continue;
    if (value === null) { $unset[`runtime.${section}`] = 1; continue; }
    if (section === 'personas') { $set['runtime.personas'] = value; continue; }
    if (section === 'branding' && value.logo) {
      const up = await Upload.findOne({ _id: value.logo, owner: admin._id });
      if (!up) throw new HttpError(404, 'image_not_found', 'That image is missing; upload it again');
      up.purpose = 'banner'; up.conversation = null; await up.save();
    }
    // Pages and templates change one at a time; pages remember when they last changed.
    for (const [k, v] of Object.entries(value)) $set[`runtime.${section}.${k}`] = section === 'pages' ? { ...v, updatedAt: now } : v;
  }
  const update = { ...(Object.keys($set).length && { $set }), ...(Object.keys($unset).length && { $unset }) };
  const doc = await SiteSettings.findOneAndUpdate({ key: 'site' }, update, { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true }).lean();
  applyRuntime(doc.runtime ?? {});
  __resetSiteCache();
  return adminRuntime();
}

// What admins see: the stored overrides and the values in effect (defaults filled in).
export function adminRuntime() {
  const rt = current;
  return {
    overrides: rt,
    effective: {
      prompt: { houseRules: config.ai.houseRules },
      models: { chat: config.ai.gemini.model, fast: config.ai.gemini.fastModel, fallbacks: config.ai.gemini.fallbackModels },
      limits: { daily: config.dailyMessageLimit, aiPerMinute: config.rateLimit.aiPerMinute },
      plans: { proDaily: config.proDailyLimit, schoolDaily: config.schoolDailyLimit, proPricePaise: config.billing.proPricePaise, schoolSeatPaise: config.billing.schoolSeatPaise, periodDays: config.billing.periodDays },
      personas: BUILT_IN_PERSONAS,
      branding: branding(),
      legal: { ownerName: rt.legal?.ownerName ?? '', contactEmail: rt.legal?.contactEmail ?? '' },
      pages: Object.fromEntries(Object.keys(DEFAULT_PAGES).map((k) => [k, page(k, { raw: true })])),
      emails: Object.fromEntries(Object.keys(DEFAULT_EMAILS).map((k) => [k, { ...DEFAULT_EMAILS[k], ...(rt.emails?.[k] ?? {}) }])),
      moderation: moderation(),
    },
    defaults: ENV,
  };
}

export function branding() {
  const b = current.branding ?? {};
  return { appName: b.appName || 'Lumen', color: b.color || null, logoUrl: b.logo ? signedUrl(b.logo) : null };
}

export function moderation() {
  return { ...MODERATION_DEFAULTS, ...(current.moderation ?? {}) };
}

const placeholders = (extra = {}) => ({
  appName: branding().appName, ownerName: current.legal?.ownerName || '', contactEmail: current.legal?.contactEmail || '', ...extra,
});

// A legal page with its placeholders filled (raw: the text as stored, for the editor).
export function page(slug, { raw = false } = {}) {
  const def = DEFAULT_PAGES[slug];
  if (!def) return null;
  const stored = current.pages?.[slug] ?? {};
  const updatedAt = stored.updatedAt ?? null;
  const title = stored.title || def.title;
  const body = stored.body || def.body;
  if (raw) return { title, body, updatedAt, custom: Boolean(stored.body) };
  const when = updatedAt ? new Date(updatedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: config.timeZone }) : 'when this service started';
  return {
    title, updatedAt,
    body: fill(body, placeholders({ updatedAt: when, ownerName: current.legal?.ownerName || 'the team behind Lumen', contactEmail: current.legal?.contactEmail || '(contact details coming soon)' })),
    complete: Boolean(current.legal?.ownerName && current.legal?.contactEmail),
  };
}

// An email ready to send: subject and plain-text body with placeholders filled.
export function emailFor(kind, values) {
  const t = { ...DEFAULT_EMAILS[kind], ...(current.emails?.[kind] ?? {}) };
  const v = placeholders(values);
  return { subject: fill(t.subject, v), text: fill(t.body, v) };
}
