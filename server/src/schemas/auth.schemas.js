import { z } from 'zod';
import { LANGUAGES, STREAM_SPEEDS, THEMES } from '../models/index.js';

export const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Not a valid id');

const name = z.string().trim().min(1, 'Enter your name').max(80, 'At most 80 characters');
const email = z.string().trim().toLowerCase().max(254).pipe(z.email('Enter a valid email address'));
// One check, so a short password gets one clear message rather than two.
export const newPassword = z.string()
  .max(128, 'At most 128 characters')
  .refine((p) => p.trim().length >= 8, 'Use at least 8 characters (spaces at the ends don\'t count)');
// Logging in only checks that something was typed; the rules apply when a password is set.
const anyPassword = z.string().min(1, 'Enter your password').max(128);

export const registerSchema = z.object({
  name, email, password: newPassword, ref: z.string().trim().toLowerCase().regex(/^[a-z0-9]{8}$/).optional(),
  // Phase Z3: the sign-up boxes (terms, privacy, age). Under 18: a parent's email for their consent.
  consent: z.object({ terms: z.boolean(), privacy: z.boolean() }).optional(),
  adult: z.boolean().optional(),
  parentEmail: z.string().trim().toLowerCase().max(254).optional(),
});
export const consentSchema = z.object({ terms: z.boolean(), privacy: z.boolean(), adult: z.boolean().default(true), parentEmail: z.string().trim().toLowerCase().max(254).optional() });
export const loginSchema = z.object({ email, password: anyPassword });

// Phase Z1: display name, status line (shown in rooms) and profile photo (an upload, or null to remove).
export const profileSchema = z.object({ name, statusLine: z.string().trim().max(80, 'At most 80 characters'), avatar: objectId.nullable() })
  .partial().refine((b) => Object.keys(b).length > 0, 'Send at least one change');

export const settingsSchema = z.object({
  botName: z.string().trim().min(1, 'Give the bot a name').max(40, 'At most 40 characters'),
  theme: z.enum(THEMES),
  language: z.enum(LANGUAGES),
  memoryEnabled: z.boolean(),
  followUps: z.boolean(),
  streamSpeed: z.enum(STREAM_SPEEDS),
  lowData: z.enum(['auto', 'on', 'off']),
  emojiLevel: z.enum(['none', 'some', 'lots']),
  lowQuota: z.enum(['auto', 'on', 'off']),
  contentFilter: z.enum(['standard', 'strict', 'kids']),
  loginAlerts: z.boolean(),
  appearance: z.object({
    accent: z.enum(['amber', 'teal', 'violet', 'rose', 'sky', 'emerald']),
    wallpaper: z.enum(['none', 'dawn', 'ocean', 'forest', 'kantha', 'dots', 'custom']),
    wallpaperUpload: objectId.nullable(),
    seasonal: z.enum(['auto', 'off', 'durga', 'diwali', 'eid', 'holi', 'christmas', 'newyear', 'boishakh', 'independence', 'republic', 'saraswati']),
    fontSize: z.enum(['sm', 'md', 'lg', 'xl']),
    indicFont: z.enum(['noto', 'system']),
    indicSize: z.enum(['sm', 'md', 'lg', 'xl']),
    dyslexiaFont: z.boolean(),
  }).partial().strict(),
  accessibility: z.object({
    highContrast: z.boolean(), reducedMotion: z.enum(['system', 'on', 'off']), largeTouch: z.boolean(), announce: z.enum(['off', 'summary', 'full']),
  }).partial().strict(),
  botAvatar: z.object({
    kind: z.enum(['letter', 'emoji', 'image']), emoji: z.string().trim().max(8), upload: objectId.nullable(),
  }).partial().strict(),
  greeting: z.string().trim().max(120),
  chat: z.object({ layout: z.enum(['bubbles', 'document']), density: z.enum(['comfortable', 'compact']), sidebar: z.enum(['left', 'right']), sendKey: z.enum(['enter', 'ctrl-enter']) }).partial().strict(),
  replyLength: z.enum(['short', 'medium', 'detailed']),
  modelMode: z.enum(['fast', 'smart']),
  locale: z.object({ numbers: z.enum(['indian', 'international']), clock: z.enum(['12', '24']), date: z.enum(['dmy', 'mdy', 'ymd']) }).partial().strict(),
  home: z.object({
    chips: z.array(z.string().trim().min(2, 'Each chip needs a few words').max(120)).max(8, 'At most 8 chips'),
    actions: z.array(z.enum(['new-temporary', 'upload-file', 'web-search', 'voice', 'learn', 'saved', 'brain', 'time', 'life', 'india'])).max(6, 'At most 6 quick actions'),
  }).partial().strict(),
  notify: z.object({
    topics: z.object({ reminders: z.boolean(), study: z.boolean(), rooms: z.boolean(), community: z.boolean(), updates: z.boolean() }).partial().strict(),
    quiet: z.object({ enabled: z.boolean(), from: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM'), to: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM') }).partial().strict(),
  }).partial().strict(),
  shareAnswers: z.boolean(),
  journeyLog: z.boolean(),
  uiLanguage: z.enum(['en', 'bn', 'hi']),
  brain: z.object({ askedBefore: z.boolean(), useKnowledge: z.boolean() }).partial().strict(),
  // A colour per tag; '' removes it.
  tagColors: z.record(z.string().trim().toLowerCase().min(1).max(30).regex(/^[^.$]+$/), z.enum(['', 'red', 'orange', 'amber', 'green', 'teal', 'sky', 'violet', 'pink', 'stone'])).refine((o) => Object.keys(o).length <= 50, 'At most 50 tags at once'),
  defaultPersona: objectId.nullable(),
  voice: z.object({
    autoRead: z.boolean(),
    voiceName: z.string().trim().max(120),
    rate: z.number().min(0.5).max(2),
    voices: z.object({ en: z.string().trim().max(120), bn: z.string().trim().max(120), hi: z.string().trim().max(120) }).partial().strict(),
    listenLang: z.enum(['', 'en-IN', 'bn-IN', 'hi-IN', 'en-US']),
    inputMode: z.enum(['tap', 'hold']),
    afterSpeech: z.enum(['send', 'review']),
  }).partial().strict(),
}).partial().strict().refine((s) => Object.keys(s).length > 0, 'Send at least one setting');

export const changePasswordSchema = z.object({
  currentPassword: anyPassword,
  newPassword,
}).refine((b) => b.currentPassword !== b.newPassword, { message: 'Pick a password different from the current one', path: ['newPassword'] });

// Phase Z3: 'scheduled' (default) keeps the account for 14 days so signing in can cancel; 'now' deletes at once.
export const deleteAccountSchema = z.object({ password: anyPassword, mode: z.enum(['scheduled', 'now']).default('scheduled') });
