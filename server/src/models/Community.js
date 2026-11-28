// Phase N: growth, community and developers. A shared prompt gallery, achievement badges, the
// "what's new" notes, a feature-idea board, personal API keys, Discord/Slack webhooks, and links
// between a Lumen account and a Telegram or WhatsApp chat.
import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;

const galleryPromptSchema = new mongoose.Schema({
  author: { type: ObjectId, ref: 'User', required: true },
  title: { type: String, trim: true, minlength: 3, maxlength: 80, required: true },
  text: { type: String, trim: true, minlength: 10, maxlength: 2000, required: true },
  category: { type: String, enum: ['study', 'work', 'writing', 'coding', 'fun', 'other'], default: 'other' },
  votes: { type: [{ type: ObjectId, ref: 'User' }], default: [] },
  voteCount: { type: Number, default: 0 },
  uses: { type: Number, default: 0 },
  hidden: { type: Boolean, default: false },
}, { timestamps: true });
galleryPromptSchema.index({ hidden: 1, voteCount: -1, createdAt: -1 });
galleryPromptSchema.index({ title: 'text', text: 'text' });

const badgeSchema = new mongoose.Schema({
  user: { type: ObjectId, ref: 'User', required: true },
  key: { type: String, required: true },
  earnedAt: { type: Date, default: Date.now },
});
badgeSchema.index({ user: 1, key: 1 }, { unique: true });

export const IDEA_STATUSES = ['open', 'planned', 'in_progress', 'done', 'declined'];
const ideaSchema = new mongoose.Schema({
  author: { type: ObjectId, ref: 'User', required: true },
  title: { type: String, trim: true, minlength: 5, maxlength: 120, required: true },
  details: { type: String, trim: true, maxlength: 2000, default: '' },
  status: { type: String, enum: IDEA_STATUSES, default: 'open' },
  votes: { type: [{ type: ObjectId, ref: 'User' }], default: [] },
  voteCount: { type: Number, default: 0 },
  adminReply: { type: String, maxlength: 1000, default: '' },
}, { timestamps: true });
ideaSchema.index({ status: 1, voteCount: -1 });

const whatsNewSchema = new mongoose.Schema({
  title: { type: String, trim: true, maxlength: 120, required: true },
  body: { type: String, trim: true, maxlength: 2000, default: '' },
  publishedAt: { type: Date, default: Date.now },
});

// key = "lmn_<prefix>_<secret>": only the prefix (to show) and a sha256 of the whole key are kept.
const apiKeySchema = new mongoose.Schema({
  user: { type: ObjectId, ref: 'User', required: true, index: true },
  name: { type: String, trim: true, maxlength: 60, required: true },
  prefix: { type: String, required: true },
  hash: { type: String, required: true, unique: true },
  lastUsedAt: { type: Date, default: null },
  revokedAt: { type: Date, default: null },
}, { timestamps: true });

const webhookSchema = new mongoose.Schema({
  user: { type: ObjectId, ref: 'User', required: true, index: true },
  kind: { type: String, enum: ['discord', 'slack'], required: true },
  name: { type: String, trim: true, maxlength: 60, default: '' },
  // The URL is a secret (anyone with it can post): kept encrypted, shown only as a hint.
  urlCipher: { type: String, required: true },
  hint: { type: String, maxlength: 80, default: '' },
  events: { type: [{ type: String, enum: ['daily_digest', 'chat_summary'] }], default: ['chat_summary'] },
  lastStatus: { type: String, maxlength: 120, default: '' },
  lastSentAt: { type: Date, default: null },
}, { timestamps: true });

const bridgeLinkSchema = new mongoose.Schema({
  user: { type: ObjectId, ref: 'User', required: true },
  provider: { type: String, enum: ['telegram', 'whatsapp'], required: true },
  // Telegram chat id, or WhatsApp phone number (wa_id).
  externalId: { type: String, required: true },
  label: { type: String, maxlength: 80, default: '' },
  chat: { type: ObjectId, ref: 'Conversation', default: null },
}, { timestamps: true });
bridgeLinkSchema.index({ provider: 1, externalId: 1 }, { unique: true });
bridgeLinkSchema.index({ user: 1, provider: 1 });

const bridgeCodeSchema = new mongoose.Schema({
  user: { type: ObjectId, ref: 'User', required: true },
  provider: { type: String, enum: ['telegram', 'whatsapp'], required: true },
  codeHash: { type: String, required: true, unique: true },
  expiresAt: { type: Date, required: true },
});
bridgeCodeSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const GalleryPrompt = mongoose.model('GalleryPrompt', galleryPromptSchema);
export const Badge = mongoose.model('Badge', badgeSchema);
export const FeatureIdea = mongoose.model('FeatureIdea', ideaSchema);
export const WhatsNew = mongoose.model('WhatsNew', whatsNewSchema);
export const ApiKey = mongoose.model('ApiKey', apiKeySchema);
export const Webhook = mongoose.model('Webhook', webhookSchema);
export const BridgeLink = mongoose.model('BridgeLink', bridgeLinkSchema);
export const BridgeCode = mongoose.model('BridgeCode', bridgeCodeSchema);
