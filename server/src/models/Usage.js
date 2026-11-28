import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;

// One row per person per day (in the app's time zone): drives the usage meter, the daily limit
// and the admin analytics.
const usageSchema = new mongoose.Schema(
  {
    user: { type: ObjectId, ref: 'User', required: true },
    day: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    messages: { type: Number, min: 0, default: 0 },
    inputTokens: { type: Number, min: 0, default: 0 },
    outputTokens: { type: Number, min: 0, default: 0 },
    cacheHits: { type: Number, min: 0, default: 0 },
    // Replies that failed (AI error or timeout). Not called "errors": Mongoose reserves that name.
    failures: { type: Number, min: 0, default: 0 },
    // Phase K: messages paid with earned credits after the daily limit.
    bonusUsed: { type: Number, min: 0, default: 0 },
  },
  { timestamps: true },
);

usageSchema.index({ user: 1, day: 1 }, { unique: true });
usageSchema.index({ day: 1 });

// Cache for repeated identical questions (the brief's "request caching"). Only stand-alone
// questions are cached (no chat history, memories or documents involved), keyed by a hash of
// the normalised question, persona and model. Rows expire on their own.
const responseCacheSchema = new mongoose.Schema(
  {
    key: { type: String, required: true },
    provider: { type: String, maxlength: 30 },
    model: { type: String, maxlength: 80 },
    content: { type: String, required: true, maxlength: 100_000 },
    suggestions: { type: [String], default: [] },
    hits: { type: Number, min: 0, default: 0 },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true },
);

responseCacheSchema.index({ key: 1 }, { unique: true });
responseCacheSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

// Requests sent to each AI model per day, in Google's quota day (US Pacific), and when the model
// said its daily quota was used up. Drives the "skip used-up models" logic and the admin view.
const modelUsageSchema = new mongoose.Schema(
  {
    day: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    model: { type: String, required: true, maxlength: 80 },
    requests: { type: Number, min: 0, default: 0 },
    exhaustedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

modelUsageSchema.index({ day: 1, model: 1 }, { unique: true });

export const Usage = mongoose.model('Usage', usageSchema);
export const ModelUsage = mongoose.model('ModelUsage', modelUsageSchema);
export const ResponseCache = mongoose.model('ResponseCache', responseCacheSchema);
