import mongoose from 'mongoose';
import { CATEGORIES } from './Persona.js';

const { ObjectId } = mongoose.Schema.Types;

export const MESSAGE_ROLES = ['user', 'assistant'];
// streaming: the reply is still arriving; stopped: the person pressed Stop (partial text kept);
// error: the AI call failed (error says why; content may hold what arrived before it failed).
export const MESSAGE_STATUSES = ['complete', 'streaming', 'stopped', 'error'];
export const RATINGS = ['up', 'down'];
export const REACTIONS = ['❤️', '😂', '🤯'];
// "Rewrite" chips and the complexity slider make a new version of a reply with one of these.
export const REWRITE_STYLES = ['shorter', 'simpler', 'formal', 'bullets', 'longer'];

const tag = { type: String, trim: true, lowercase: true, minlength: 1, maxlength: 30 };

// ---------------------------------------------------------------------------------------------
// Conversation: one chat. Messages form a tree (each points at its parent), so editing an earlier
// message starts a new branch instead of overwriting; activeLeaf is the branch being shown.
const conversationSchema = new mongoose.Schema(
  {
    owner: { type: ObjectId, ref: 'User', required: true },
    title: { type: String, trim: true, maxlength: 120, default: 'New chat' },
    // 'auto' titles are written by the AI after the first reply; a title the person types wins.
    titleSource: { type: String, enum: ['auto', 'user'], default: 'auto' },
    category: { type: String, enum: CATEGORIES, default: 'general' },
    persona: { type: ObjectId, ref: 'Persona', default: null },
    pinnedAt: { type: Date, default: null },
    tags: { type: [tag], default: [], validate: [(v) => v.length <= 10, 'At most 10 tags'] },
    archivedAt: { type: Date, default: null },
    // Phase P: in the trash since (removed for good 30 days later); null = not deleted.
    deletedAt: { type: Date, default: null },
    activeLeaf: { type: ObjectId, ref: 'Message', default: null },
    // PDFs this chat answers from (step 8).
    documents: { type: [{ type: ObjectId, ref: 'Document' }], default: [] },
    // Group room (step 9): the owner invites people by link; everyone sees replies stream live.
    room: {
      enabled: { type: Boolean, default: false },
      // sha256 of the invite token; the token itself is only shown to the owner once.
      inviteTokenHash: { type: String, default: null },
      members: {
        type: [new mongoose.Schema({
          user: { type: ObjectId, ref: 'User', required: true },
          joinedAt: { type: Date, default: Date.now },
        }, { _id: false })],
        default: [],
      },
      // Phase J: what the host decided for this room.
      settings: {
        template: { type: String, enum: ['study', 'trip', 'project', 'friends', null], default: null },
        // When the AI answers: every message, only when @mentioned, only the host's, or never.
        aiMode: { type: String, enum: ['always', 'mention', 'host', 'paused'], default: 'always' },
        // AI replies a day in this room (null = no room limit; everyone's own daily limit still applies).
        aiLimit: { type: Number, min: 1, max: 500, default: null },
        allowAnonymous: { type: Boolean, default: false },
        recap: { type: Boolean, default: false },
        instructions: { type: String, maxlength: 1000, default: '' },
        // Phase Z1: how the room looks and what new members see first.
        icon: { type: String, maxlength: 16, default: '' },
        banner: { type: ObjectId, ref: 'Upload', default: null },
        rules: { type: String, maxlength: 1500, default: '' },
        welcome: { type: String, maxlength: 500, default: '' },
      },
    },
    lastMessageAt: { type: Date, default: Date.now },
    messageCount: { type: Number, default: 0, min: 0 },
    // Set while the AI is answering in this chat, so two messages can't be answered at once
    // (they would fork the conversation). Treated as stale after a few minutes (crash safety).
    replyingSince: { type: Date, default: null },
    // Messages pinned to the top of this chat (newest last), at most 20.
    pinnedMessages: { type: [{ type: ObjectId, ref: 'Message' }], default: [], validate: [(v) => v.length <= 20, 'At most 20 pinned messages'] },
    // Temporary (incognito) chat: hidden from the list and search, uses and makes no memories,
    // deleted automatically once expiresAt passes (24 h after the last message).
    temporary: { type: Boolean, default: false },
    expiresAt: { type: Date, default: null },
    // A side thread opened on one message of another chat; a summary can be merged back.
    threadOf: {
      chat: { type: ObjectId, ref: 'Conversation', default: null },
      message: { type: ObjectId, ref: 'Message', default: null },
      quote: { type: String, maxlength: 4000, default: '' },
    },
    // Phase G. How the AI behaves in this chat (study, exam, debate, ...) and its settings.
    mode: {
      id: { type: String, maxlength: 30, default: null },
      options: { type: mongoose.Schema.Types.Mixed, default: undefined },
    },
    devilsAdvocate: { type: Boolean, default: false },
    // "End & score" for practice modes.
    modeResult: {
      type: new mongoose.Schema({
        score: Number, summary: String, strengths: [String], improve: [String], at: Date, turns: Number,
      }, { _id: false }),
      default: undefined,
    },
  },
  { timestamps: true },
);
conversationSchema.index({ temporary: 1, expiresAt: 1 });
conversationSchema.index({ 'threadOf.message': 1, owner: 1 });

// Sidebar: my chats, pinned first, then most recent.
conversationSchema.index({ owner: 1, archivedAt: 1, pinnedAt: -1, lastMessageAt: -1 });
// Rooms I was invited to.
conversationSchema.index({ 'room.members.user': 1, lastMessageAt: -1 });
conversationSchema.index({ owner: 1, tags: 1 });
conversationSchema.index({ deletedAt: 1 }, { partialFilterExpression: { deletedAt: { $type: 'date' } } });
conversationSchema.index(
  { 'room.inviteTokenHash': 1 },
  { unique: true, partialFilterExpression: { 'room.inviteTokenHash': { $type: 'string' } } },
);

// ---------------------------------------------------------------------------------------------
const citationSchema = new mongoose.Schema(
  {
    document: { type: ObjectId, ref: 'Document', required: true },
    name: { type: String, maxlength: 200 },
    page: { type: Number, min: 1 },
    // 'page' (PDFs, photos of pages) or 'part' (Word and text files, split into parts).
    unit: { type: String, enum: ['page', 'part'], default: 'page' },
    snippet: { type: String, maxlength: 400 },
  },
  { _id: false },
);

const messageSchema = new mongoose.Schema(
  {
    conversation: { type: ObjectId, ref: 'Conversation', required: true },
    // null for the first message of a chat. Siblings (same parent) are the alternative branches.
    parent: { type: ObjectId, ref: 'Message', default: null },
    role: { type: String, enum: MESSAGE_ROLES, required: true },
    // Who typed it (user messages). In a room this tells members apart.
    author: { type: ObjectId, ref: 'User', default: null },
    content: { type: String, default: '', maxlength: 100_000 },
    status: { type: String, enum: MESSAGE_STATUSES, default: 'complete' },
    error: {
      type: new mongoose.Schema({ code: String, message: String }, { _id: false }),
      default: undefined,
    },
    // Assistant replies: where the text came from and what it cost.
    provider: { type: String, maxlength: 30, default: null },
    model: { type: String, maxlength: 80, default: null },
    tokens: {
      input: { type: Number, min: 0, default: 0 },
      output: { type: Number, min: 0, default: 0 },
    },
    latencyMs: { type: Number, min: 0, default: null },
    // Answered from the cache of repeated identical questions instead of a new AI call.
    fromCache: { type: Boolean, default: false },
    // Follow-up suggestion chips shown under the reply.
    suggestions: { type: [{ type: String, maxlength: 200 }], default: [] },
    citations: { type: [citationSchema], default: [] },
    // Language the user wrote in, as detected (for "reply in my language").
    language: { type: String, maxlength: 20, default: null },
    // Long pasted text sent with a question, kept apart from the typed message.
    attachments: {
      type: [new mongoose.Schema({
        name: { type: String, trim: true, maxlength: 100, required: true },
        text: { type: String, maxlength: 60_000, required: true },
      }, { _id: false })],
      default: [],
    },
    // ❤️ 😂 🤯 from anyone who can see the chat: one of each per person.
    reactions: {
      type: [new mongoose.Schema({
        user: { type: ObjectId, ref: 'User', required: true },
        emoji: { type: String, enum: REACTIONS, required: true },
      }, { _id: false })],
      default: [],
    },
    // A rewritten version of a reply: which rewrite made it ('shorter', 'level-2', …).
    variant: { type: String, maxlength: 20, default: null },
    // Phase O: the A/B test (and its variant) this reply was part of.
    experiment: { type: new mongoose.Schema({ id: { type: ObjectId, ref: 'Experiment' }, variant: String }, { _id: false }), default: null },
    // Phase C. Images sent with a question (stored as Uploads).
    images: {
      type: [new mongoose.Schema({
        upload: { type: ObjectId, ref: 'Upload', required: true },
        name: { type: String, maxlength: 120 },
        mime: { type: String, maxlength: 40 },
      }, { _id: false })],
      default: [],
    },
    // The person asked for a web search with this question.
    webSearch: { type: Boolean, default: false },
    // Phase J: asked anonymously in a room (the name is hidden from everyone, including the AI).
    anonymous: { type: Boolean, default: false },
    // Phase Z2: a room message the host (or an admin) removed; its text is wiped.
    removedBy: { type: ObjectId, ref: 'User', default: null },
    removedAt: { type: Date, default: null },
    // Where a reply's facts came from: pages it read or cited, search results.
    sources: {
      type: [new mongoose.Schema({
        url: { type: String, maxlength: 2000, required: true },
        title: { type: String, maxlength: 200, default: '' },
        kind: { type: String, enum: ['cited', 'page', 'search', 'wikipedia'], default: 'cited' },
      }, { _id: false })],
      default: [],
    },
    searchQueries: { type: [{ type: String, maxlength: 300 }], default: [] },
    // Google asks apps to show its search suggestions (HTML) with answers grounded in Google Search.
    searchSuggestions: { type: String, maxlength: 20_000, default: '' },
    // How the web search was done: 'google', 'wikipedia', or 'failed'.
    searchProvider: { type: String, maxlength: 20, default: null },
    // A side thread on this message was summarised and merged back.
    thread: {
      chat: { type: ObjectId, ref: 'Conversation', default: null },
      summary: { type: String, maxlength: 2000, default: '' },
      mergedAt: { type: Date, default: null },
    },
    // Phase E. A second model's check of this reply (on demand).
    factCheck: {
      type: new mongoose.Schema({
        verdict: { type: String, enum: ['agree', 'disagree', 'unsure'], required: true },
        confidence: { type: String, enum: ['high', 'medium', 'low'], default: 'medium' },
        summary: { type: String, maxlength: 600, default: '' },
        issues: [new mongoose.Schema({ claim: { type: String, maxlength: 300 }, correction: { type: String, maxlength: 500 } }, { _id: false })],
        flags: [new mongoose.Schema({ quote: { type: String, maxlength: 200 }, reason: { type: String, maxlength: 300 } }, { _id: false })],
        model: { type: String, maxlength: 80 },
        sameModel: { type: Boolean, default: false },
        checkedAt: Date,
        // The check is for this exact text; an edit or longer text makes it stale.
        contentLength: Number,
      }, { _id: false }),
      default: undefined,
    },
    // What went into this reply, for "Why did it say that?".
    basis: {
      type: new mongoose.Schema({
        recorded: { type: Boolean, default: true },
        persona: { type: String, maxlength: 80, default: '' },
        memories: [{ type: String, maxlength: 300 }],
        language: { type: String, maxlength: 40, default: '' },
        history: { type: Number, default: 0 },
        media: { type: Number, default: 0 },
        notes: [{ type: String, maxlength: 200 }],
      }, { _id: false }),
      default: undefined,
    },
  },
  { timestamps: true },
);

// Loading a chat and finding a message's branches.
messageSchema.index({ conversation: 1, parent: 1, createdAt: 1 });
messageSchema.index({ conversation: 1, createdAt: 1 });
// Search across all chats (step 4); results are filtered to chats the person can see.
// language_override is moved off "language": by default MongoDB would read our own language
// field (e.g. "hinglish") as the text-search language and refuse the insert.
messageSchema.index(
  { content: 'text' },
  { default_language: 'none', language_override: 'textSearchLanguage', name: 'content_text' },
);
// Admin analytics: replies per day, response times, errors.
messageSchema.index({ role: 1, createdAt: -1 });

// ---------------------------------------------------------------------------------------------
// A rating (thumbs up/down + optional comment) on an AI reply. One per person per reply.
const feedbackSchema = new mongoose.Schema(
  {
    message: { type: ObjectId, ref: 'Message', required: true },
    conversation: { type: ObjectId, ref: 'Conversation', required: true },
    user: { type: ObjectId, ref: 'User', required: true },
    rating: { type: String, enum: RATINGS, required: true },
    comment: { type: String, trim: true, maxlength: 1000, default: '' },
  },
  { timestamps: true },
);

feedbackSchema.index({ message: 1, user: 1 }, { unique: true });
feedbackSchema.index({ rating: 1, createdAt: -1 });

// Phase J: a room's shared to-do list.
const roomTodoSchema = new mongoose.Schema({
  chat: { type: ObjectId, ref: 'Conversation', required: true, index: true },
  text: { type: String, trim: true, maxlength: 200, required: true },
  done: { type: Boolean, default: false },
  by: { type: ObjectId, ref: 'User', default: null },
  doneBy: { type: ObjectId, ref: 'User', default: null },
}, { timestamps: true });
export const RoomTodo = mongoose.model('RoomTodo', roomTodoSchema);

export const Conversation = mongoose.model('Conversation', conversationSchema);
export const Message = mongoose.model('Message', messageSchema);
export const Feedback = mongoose.model('Feedback', feedbackSchema);
