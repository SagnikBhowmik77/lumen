// Phase Q: the "second brain". Meaning vectors (Gemini embeddings) of the person's own questions
// and chats, their knowledge base, and smart folders.
import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;

// One per question the person asked (their own messages only), for "Ask my past chats" and
// "You asked this before".
const questionVectorSchema = new mongoose.Schema({
  user: { type: ObjectId, ref: 'User', required: true },
  chat: { type: ObjectId, ref: 'Conversation', required: true },
  message: { type: ObjectId, ref: 'Message', required: true, unique: true },
  text: { type: String, maxlength: 600, required: true },
  vector: { type: [Number], required: true },
  at: { type: Date, required: true }, // when the question was asked
});
questionVectorSchema.index({ user: 1, at: -1 });
questionVectorSchema.index({ chat: 1 });

// One per person per chat: the sum of its question vectors (the direction is what counts), for
// related chats and smart folders.
const chatVectorSchema = new mongoose.Schema({
  user: { type: ObjectId, ref: 'User', required: true },
  chat: { type: ObjectId, ref: 'Conversation', required: true },
  sum: { type: [Number], required: true },
  count: { type: Number, default: 0 },
}, { timestamps: true });
chatVectorSchema.index({ user: 1, chat: 1 }, { unique: true });
chatVectorSchema.index({ chat: 1 });

export const KNOWLEDGE_KINDS = ['note', 'snippet', 'link'];
const knowledgeSchema = new mongoose.Schema({
  user: { type: ObjectId, ref: 'User', required: true, index: true },
  kind: { type: String, enum: KNOWLEDGE_KINDS, required: true },
  title: { type: String, trim: true, minlength: 1, maxlength: 120, required: true },
  text: { type: String, trim: true, maxlength: 8000, default: '' },
  url: { type: String, trim: true, maxlength: 500, default: '' },
  // For links: the page's own text, read once when saved (shortened).
  pageText: { type: String, maxlength: 6000, default: '' },
  tags: { type: [String], default: [] },
  useInAnswers: { type: Boolean, default: true },
  vector: { type: [Number], default: undefined },
  vectorOf: { type: String, default: '' }, // hash of what was embedded (re-embedded when it changes)
}, { timestamps: true });
knowledgeSchema.index({ user: 1, updatedAt: -1 });

// "All chats about JavaScript": a meaning query and/or tags and a category.
const smartFolderSchema = new mongoose.Schema({
  user: { type: ObjectId, ref: 'User', required: true, index: true },
  name: { type: String, trim: true, minlength: 1, maxlength: 60, required: true },
  emoji: { type: String, maxlength: 8, default: '📁' },
  query: { type: String, trim: true, maxlength: 200, default: '' },
  tags: { type: [String], default: [] },
  category: { type: String, maxlength: 40, default: '' },
  vector: { type: [Number], default: undefined },
  threshold: { type: Number, min: 0.3, max: 0.95, default: 0.65 }, // live: on-topic 0.78, off-topic 0.53
}, { timestamps: true });

export const QuestionVector = mongoose.model('QuestionVector', questionVectorSchema);
export const ChatVector = mongoose.model('ChatVector', chatVectorSchema);
export const KnowledgeItem = mongoose.model('KnowledgeItem', knowledgeSchema);
export const SmartFolder = mongoose.model('SmartFolder', smartFolderSchema);
