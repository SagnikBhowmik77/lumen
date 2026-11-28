import mongoose from 'mongoose';
import { signedUrl } from '../uploadLinks.js';

const { ObjectId } = mongoose.Schema.Types;

export const ROLES = ['user', 'admin'];
export const THEMES = ['system', 'light', 'dark'];
// How replies appear: word by word as they arrive, a smoothed typing effect, or all at once.
export const STREAM_SPEEDS = ['natural', 'fast', 'instant'];
// Languages Lumen can be told to answer in. 'auto' = answer in the language the message was written in.
export const LANGUAGES = ['auto', 'en', 'bn', 'hi', 'hinglish', 'ta', 'te', 'mr', 'gu', 'ur', 'es', 'fr', 'de', 'ar', 'ja'];

// Personal chatbot settings from the brief ("chatbot name, theme mode") plus the starter-set features.
const settingsSchema = new mongoose.Schema(
  {
    botName: { type: String, trim: true, minlength: 1, maxlength: 40, default: 'Lumen' },
    theme: { type: String, enum: THEMES, default: 'system' },
    language: { type: String, enum: LANGUAGES, default: 'auto' },
    // Long-term memory: when off, nothing new is remembered and saved memories are not used.
    memoryEnabled: { type: Boolean, default: true },
    // Follow-up suggestion chips under each reply.
    followUps: { type: Boolean, default: true },
    streamSpeed: { type: String, enum: STREAM_SPEEDS, default: 'natural' },
    // Phase T: low-data mode. 'auto' follows the phone's data-saver / slow connection; 'on' also asks for short answers.
    lowData: { type: String, enum: ['auto', 'on', 'off'], default: 'auto' },
    // Phase O: share which pages and buttons I use (never message text) to help improve Lumen.
    journeyLog: { type: Boolean, default: true },
    // Phase P: the language of the app's buttons and menus (replies follow what people write).
    uiLanguage: { type: String, enum: ['en', 'bn', 'hi'], default: 'en' },
    // Phase Q: second brain. "You asked this before" before a new chat's first question; the
    // knowledge base in replies. Tag colours: { tag: colour }.
    brain: {
      askedBefore: { type: Boolean, default: true },
      useKnowledge: { type: Boolean, default: true },
    },
    tagColors: { type: Map, of: { type: String, enum: ['red', 'orange', 'amber', 'green', 'teal', 'sky', 'violet', 'pink', 'stone'] }, default: {} },
    // Phase L: how strict replies are (standard / strict / kids), and alerts for new sign-ins.
    contentFilter: { type: String, enum: ['standard', 'strict', 'kids'], default: 'standard' },
    loginAlerts: { type: Boolean, default: true },
    // Phase W: the special mode (one at a time). Changed only through /api/special (and, for kids
    // mode on a managed account, by the parent / teacher).
    special: {
      mode: { type: String, enum: ['off', 'kids', 'elderly', 'exam'], default: 'off' },
      since: { type: Date, default: null },
      kidsBy: { type: String, enum: ['self', 'guardian', null], default: null },
      exam: { type: new mongoose.Schema({ name: String, at: Date, endsAt: Date }, { _id: false }), default: null },
    },
    // Phase M: how Lumen looks and reads.
    appearance: {
      accent: { type: String, enum: ['amber', 'teal', 'violet', 'rose', 'sky', 'emerald'], default: 'amber' },
      wallpaper: { type: String, enum: ['none', 'dawn', 'ocean', 'forest', 'kantha', 'dots', 'custom'], default: 'none' },
      wallpaperUpload: { type: ObjectId, ref: 'Upload', default: null },
      // 'auto' follows the festival calendar; a festival name keeps that theme on; 'off' never.
      seasonal: { type: String, enum: ['auto', 'off', 'durga', 'diwali', 'eid', 'holi', 'christmas', 'newyear', 'boishakh', 'independence', 'republic', 'saraswati'], default: 'auto' },
      fontSize: { type: String, enum: ['sm', 'md', 'lg', 'xl'], default: 'md' },
      // Phase Z1: Bengali / Devanagari text: Lumen's Noto Sans or the device's own font, at its own size.
      indicFont: { type: String, enum: ['noto', 'system'], default: 'noto' },
      indicSize: { type: String, enum: ['sm', 'md', 'lg', 'xl'], default: 'md' },
      dyslexiaFont: { type: Boolean, default: false },
    },
    accessibility: {
      highContrast: { type: Boolean, default: false },
      // 'system' follows the device's "reduce motion" setting.
      reducedMotion: { type: String, enum: ['system', 'on', 'off'], default: 'system' },
      largeTouch: { type: Boolean, default: false },
      // What screen readers hear as replies stream: nothing, a short summary, or the whole reply.
      announce: { type: String, enum: ['off', 'summary', 'full'], default: 'summary' },
    },
    botAvatar: {
      kind: { type: String, enum: ['letter', 'emoji', 'image'], default: 'letter' },
      emoji: { type: String, maxlength: 8, default: '' },
      upload: { type: ObjectId, ref: 'Upload', default: null },
    },
    greeting: { type: String, trim: true, maxlength: 120, default: '' },
    // Phase Z1: how the chat screen looks and behaves (applied in the browser).
    chat: {
      layout: { type: String, enum: ['bubbles', 'document'], default: 'bubbles' },
      density: { type: String, enum: ['comfortable', 'compact'], default: 'comfortable' },
      sidebar: { type: String, enum: ['left', 'right'], default: 'left' },
      sendKey: { type: String, enum: ['enter', 'ctrl-enter'], default: 'enter' },
    },
    // Phase Z1: default answer length, and the fast or the more careful model.
    replyLength: { type: String, enum: ['short', 'medium', 'detailed'], default: 'medium' },
    modelMode: { type: String, enum: ['fast', 'smart'], default: 'smart' },
    // Phase Z1: numbers (1,00,000 or 100,000), clock and dates.
    locale: {
      numbers: { type: String, enum: ['indian', 'international'], default: 'indian' },
      clock: { type: String, enum: ['12', '24'], default: '12' },
      date: { type: String, enum: ['dmy', 'mdy', 'ymd'], default: 'dmy' },
    },
    // Phase Z1: the person's own new-chat chips and quick actions ([] = Lumen's suggestions).
    home: {
      chips: { type: [{ type: String, trim: true, maxlength: 120 }], default: [] },
      actions: { type: [{ type: String, enum: ['new-temporary', 'upload-file', 'web-search', 'voice', 'learn', 'saved', 'brain', 'time', 'life', 'india'] }], default: [] },
    },
    // Phase Z1: which notifications to get, and quiet hours (no pushes; the inbox still fills).
    notify: {
      topics: {
        reminders: { type: Boolean, default: true },
        study: { type: Boolean, default: true },
        rooms: { type: Boolean, default: true },
        community: { type: Boolean, default: true },
        updates: { type: Boolean, default: true },
      },
      quiet: {
        enabled: { type: Boolean, default: false },
        from: { type: String, match: /^([01]\d|2[0-3]):[0-5]\d$/, default: '23:00' },
        to: { type: String, match: /^([01]\d|2[0-3]):[0-5]\d$/, default: '07:00' },
      },
    },
    // Phase K: low-quota mode (auto = when few messages are left or the main model is used up),
    // and whether answers to general questions may be shared with others asking the same thing.
    lowQuota: { type: String, enum: ['auto', 'on', 'off'], default: 'auto' },
    shareAnswers: { type: Boolean, default: true },
    // Phase G: how many emoji replies use.
    emojiLevel: { type: String, enum: ['none', 'some', 'lots'], default: 'some' },
    // Persona used for new chats (null = Lumen's own default voice).
    defaultPersona: { type: ObjectId, ref: 'Persona', default: null },
    // Read replies aloud in the browser (Web Speech API; nothing is sent anywhere).
    // Phase I: the opt-in daily digest, sent at this hour (app time zone).
    digest: {
      enabled: { type: Boolean, default: false },
      hour: { type: Number, min: 0, max: 23, default: 8 },
    },
    voice: {
      autoRead: { type: Boolean, default: false },
      voiceName: { type: String, trim: true, maxlength: 120, default: '' },
      rate: { type: Number, min: 0.5, max: 2, default: 1 },
      // Phase E: a voice per language, so mixed Bengali/Hindi/English replies use the right one.
      voices: {
        en: { type: String, trim: true, maxlength: 120, default: '' },
        bn: { type: String, trim: true, maxlength: 120, default: '' },
        hi: { type: String, trim: true, maxlength: 120, default: '' },
      },
      // Language the microphone listens in ('' = follow the reply-language setting).
      listenLang: { type: String, enum: ['', 'en-IN', 'bn-IN', 'hi-IN', 'en-US'], default: '' },
      // Phase Z1: tap to start / hold to talk, and send what was heard at once or let me check it first.
      inputMode: { type: String, enum: ['tap', 'hold'], default: 'tap' },
      afterSpeech: { type: String, enum: ['send', 'review'], default: 'review' },
    },
  },
  { _id: false },
);

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    // Phase Z1: profile photo and a short status line, shown to others in group rooms.
    avatar: { type: ObjectId, ref: 'Upload', default: null },
    statusLine: { type: String, trim: true, maxlength: 80, default: '' },
    // Phase Z3: email confirmed (link, a password reset, or Google/GitHub sign-in).
    emailVerifiedAt: { type: Date, default: null },
    // Phase Z3: terms + privacy accepted (asked again after they change); under 18 needs a parent.
    consent: {
      at: { type: Date, default: null },
      adult: { type: Boolean, default: null },
      parentEmail: { type: String, trim: true, lowercase: true, maxlength: 254, default: '' },
      parentConsentAt: { type: Date, default: null },
    },
    // Phase Z3: asked to delete the account; it is removed at deleteAt unless they sign in before.
    deletion: {
      requestedAt: { type: Date, default: undefined },
      deleteAt: { type: Date, default: undefined },
    },
    // Stored lowercase so "Asha@X.com" and "asha@x.com" are the same account.
    email: { type: String, required: true, trim: true, lowercase: true, maxlength: 254 },
    // Never returned unless a query asks for it with .select('+passwordHash').
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, enum: ROLES, default: 'user' },
    settings: { type: settingsSchema, default: () => ({}) },
    // Per-person override of the daily message limit (null = the server default).
    dailyMessageLimit: { type: Number, min: 0, default: null },
    // Phase N: when they last opened "What's new" (newer notes show a dot / popup).
    whatsNewSeenAt: { type: Date, default: null },
    // Phase K: messages earned (feedback, invites, referrals), used after the daily limit.
    credits: { type: Number, min: 0, default: 0 },
    // Phase X: a paid plan (Pro, or a school plan through an institution) and when it ends.
    plan: {
      tier: { type: String, enum: ['free', 'pro', 'school'], default: 'free' },
      until: { type: Date, default: null },
      via: { type: ObjectId, ref: 'Institution', default: null },
    },
    referralCode: { type: String, default: null },
    referredBy: { type: ObjectId, ref: 'User', default: null },
    // Bumped on "log out everywhere" and password change; tokens carry it and stop working when it changes.
    tokenVersion: { type: Number, default: 0, select: false },
    // Set by an admin to block sign-in without deleting the account.
    disabledAt: { type: Date, default: null },
    lastActiveAt: { type: Date, default: null },
    // Their own Gemini API key (bring your own key): AES-256-GCM encrypted, never returned.
    // With a key, replies use it and the daily message limit does not apply.
    // Phase L: two-factor sign-in (authenticator app). Secrets are encrypted and never returned.
    twoFactor: {
      enabled: { type: Boolean, default: false },
      secretCipher: { type: String, default: null, select: false },
      pendingCipher: { type: String, default: null, select: false },
      lastStep: { type: Number, default: null },
      enabledAt: { type: Date, default: null },
      recoveryHashes: { type: [String], default: [], select: false },
    },
    // Phase L: a parent or teacher who manages this account (sets its filter and daily limit).
    guardian: { type: ObjectId, ref: 'User', default: null },
    guardianRole: { type: String, enum: ['parent', 'teacher', null], default: null },
    guardianSince: { type: Date, default: null },
    // Phase L: Google / GitHub accounts linked for sign-in (their ids), and whether a password exists.
    oauth: {
      google: { type: String, default: null },
      github: { type: String, default: null },
    },
    passwordSet: { type: Boolean, default: true },
    aiKey: {
      cipher: { type: String, default: null, select: false },
      last4: { type: String, default: null },
      addedAt: { type: Date, default: null },
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret) {
        ret.id = String(ret._id);
        delete ret._id;
        delete ret.__v;
        delete ret.passwordHash;
        delete ret.tokenVersion;
        // Phase L: only whether two-factor is on, and which sign-in providers are linked.
        ret.twoFactor = { enabled: Boolean(ret.twoFactor?.enabled) };
        ret.linked = { google: Boolean(ret.oauth?.google), github: Boolean(ret.oauth?.github) };
        delete ret.oauth;
        ret.avatarUrl = ret.avatar ? signedUrl(ret.avatar) : null;
        return ret;
      },
    },
  },
);

userSchema.index({ email: 1 }, { unique: true });
// Admin panel: newest and most recently active people.
userSchema.index({ createdAt: -1 });
userSchema.index({ lastActiveAt: -1 });

userSchema.index({ referralCode: 1 }, { unique: true, partialFilterExpression: { referralCode: { $type: 'string' } } });

userSchema.index({ 'oauth.google': 1 }, { unique: true, partialFilterExpression: { 'oauth.google': { $type: 'string' } } });
userSchema.index({ 'oauth.github': 1 }, { unique: true, partialFilterExpression: { 'oauth.github': { $type: 'string' } } });
userSchema.index({ guardian: 1 }, { partialFilterExpression: { guardian: { $type: 'objectId' } } });

export const User = mongoose.model('User', userSchema);
