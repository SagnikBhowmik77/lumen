import { z } from 'zod';
import { CATEGORIES, RATINGS, REACTIONS, REWRITE_STYLES } from '../models/index.js';
import { objectId } from './auth.schemas.js';

const title = z.string().trim().min(1, 'Give the chat a title').max(120, 'At most 120 characters');
// Lowercased, trimmed and without duplicates: [" Exam ", "exam", "DSA"] -> ["exam", "dsa"].
const tags = z.array(z.string().trim().toLowerCase().min(1).max(30, 'Tags are at most 30 characters'))
  .max(10, 'At most 10 tags')
  .transform((list) => [...new Set(list)]);
const flag = z.enum(['true', 'false']).transform((v) => v === 'true');

export const chatParams = z.object({ id: objectId });
export const messageParams = z.object({ id: objectId, messageId: objectId });

export const createChatSchema = z.object({
  title: title.optional(),
  category: z.enum(CATEGORIES).optional(),
  // Omitted = my default persona; null = no persona.
  personaId: objectId.nullable().optional(),
  tags: tags.optional(),
  // Temporary (incognito) chat: not listed, no memories, deleted after 24 h.
  temporary: z.boolean().optional(),
  mode: z.object({ id: z.string().max(30), options: z.record(z.string(), z.unknown()).optional() }).nullable().optional(),
});

export const updateChatSchema = z.object({
  title,
  category: z.enum(CATEGORIES),
  personaId: objectId.nullable(),
  tags,
  pinned: z.boolean(),
  archived: z.boolean(),
  // Phase G: chat mode (null = normal) and devil's advocate.
  mode: z.object({ id: z.string().max(30), options: z.record(z.string(), z.unknown()).optional() }).nullable(),
  devilsAdvocate: z.boolean(),
}).partial().strict().refine((b) => Object.keys(b).length > 0, 'Send at least one change');

export const listChatsQuery = z.object({
  archived: flag.default(false),
  pinned: flag.optional(),
  category: z.enum(CATEGORIES).optional(),
  tag: z.string().trim().toLowerCase().max(30).optional(),
  // Matches chat titles.
  q: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export const searchQuery = z.object({
  q: z.string().trim().min(2, 'Type at least 2 characters').max(200),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export const attachmentsSchema = z.array(z.object({
  name: z.string().trim().min(1).max(100),
  text: z.string().min(1).max(60_000, 'An attachment can be at most 60,000 characters'),
})).max(3, 'At most 3 attachments').refine((list) => list.reduce((n, a) => n + a.text.length, 0) <= 60_000, 'Attachments can be at most 60,000 characters in all');

export const sendMessageSchema = z.object({
  content: z.string().trim().min(1, 'Type a message').max(8000, 'At most 8000 characters'),
  attachments: attachmentsSchema.optional(),
  // Images uploaded first (POST /api/uploads), sent with the question.
  imageIds: z.array(objectId).max(4, 'At most 4 images per message').optional(),
  // Search the web for this question (Google if available, else Wikipedia).
  webSearch: z.boolean().optional(),
  // Phase J: ask anonymously in a room that allows it.
  anonymous: z.boolean().optional(),
});
// Editing a question changes only its text.
export const editMessageSchema = z.object({
  content: z.string().trim().min(1, 'Type a message').max(8000, 'At most 8000 characters'),
});

// Regenerate, optionally as a rewrite ("Shorter", "Simpler", …) or at a complexity level
// (1 = explain like I'm 10 … 5 = expert).
export const regenerateSchema = z.object({
  style: z.enum(REWRITE_STYLES).optional(),
  level: z.number().int().min(1).max(5).optional(),
}).strict().refine((b) => !(b.style && b.level), 'Pick a style or a level, not both');

export const reactionSchema = z.object({ emoji: z.enum(REACTIONS) });
export const exportQuery = z.object({ format: z.enum(['md', 'txt']).default('md') });

// "Show version `index` (0-based) of message `messageId`".
export const branchSchema = z.object({
  messageId: objectId,
  index: z.number().int().min(0),
});

export const feedbackSchema = z.object({
  rating: z.enum(RATINGS),
  comment: z.string().trim().max(1000).default(''),
});

// Translate a message into one of the reply languages (not "auto").
export const translateSchema = z.object({ language: z.string().trim().min(2).max(10) });
