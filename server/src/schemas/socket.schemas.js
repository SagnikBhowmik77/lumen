import { z } from 'zod';
import { objectId } from './auth.schemas.js';
import { branchSchema, editMessageSchema, sendMessageSchema } from './chat.schemas.js';
import { REWRITE_STYLES } from '../models/index.js';

// Payloads the app sends over the live connection.
export const chatRef = z.object({ chatId: objectId });
export const sendPayload = chatRef.extend(sendMessageSchema.shape);
export const regeneratePayload = chatRef.extend({
  messageId: objectId,
  style: z.enum(REWRITE_STYLES).optional(),
  level: z.number().int().min(1).max(5).optional(),
});
export const typingPayload = chatRef.extend({ typing: z.boolean() });
export const editPayload = chatRef.extend({ messageId: objectId, ...editMessageSchema.shape });
export const branchPayload = chatRef.extend(branchSchema.shape);
