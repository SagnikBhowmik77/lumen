// Phase B: things people keep from their chats.
//   Bookmark     a saved message (the "Saved" page)
//   Share        a public, read-only snapshot of a chat (later messages stay private)
//   SavedPrompt  a reusable prompt, inserted with a slash command (/email, /summary, …)
import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;

const bookmarkSchema = new mongoose.Schema(
  {
    user: { type: ObjectId, ref: 'User', required: true },
    message: { type: ObjectId, ref: 'Message', required: true },
    conversation: { type: ObjectId, ref: 'Conversation', required: true },
    note: { type: String, trim: true, maxlength: 200, default: '' },
  },
  { timestamps: true },
);
bookmarkSchema.index({ user: 1, message: 1 }, { unique: true });
bookmarkSchema.index({ user: 1, createdAt: -1 });
export const Bookmark = mongoose.model('Bookmark', bookmarkSchema);

// The snapshot is copied in, so the shared page never shows anything added to the chat later,
// and deleting the share (or the chat) takes it down.
const sharedMessageSchema = new mongoose.Schema(
  {
    role: { type: String, enum: ['user', 'assistant'], required: true },
    content: { type: String, maxlength: 100_000, default: '' },
    createdAt: { type: Date },
  },
  { _id: false },
);
const shareSchema = new mongoose.Schema(
  {
    token: { type: String, required: true, unique: true },
    owner: { type: ObjectId, ref: 'User', required: true },
    conversation: { type: ObjectId, ref: 'Conversation', required: true },
    title: { type: String, maxlength: 120, default: 'Shared chat' },
    botName: { type: String, maxlength: 40, default: 'Lumen' },
    messages: { type: [sharedMessageSchema], default: [] },
    views: { type: Number, default: 0 },
  },
  { timestamps: true },
);
shareSchema.index({ owner: 1, createdAt: -1 });
shareSchema.index({ conversation: 1 });
export const Share = mongoose.model('Share', shareSchema);

const savedPromptSchema = new mongoose.Schema(
  {
    user: { type: ObjectId, ref: 'User', required: true },
    // Typed after a slash: /email, /exam-notes
    command: { type: String, required: true, trim: true, lowercase: true, match: /^[a-z0-9][a-z0-9-]{1,23}$/ },
    title: { type: String, required: true, trim: true, maxlength: 60 },
    text: { type: String, required: true, trim: true, maxlength: 4000 },
  },
  { timestamps: true },
);
savedPromptSchema.index({ user: 1, command: 1 }, { unique: true });
export const SavedPrompt = mongoose.model('SavedPrompt', savedPromptSchema);
