import { z } from 'zod';
import { objectId } from './auth.schemas.js';

export const askSchema = z.object({
  question: z.string().trim().min(1, 'Type a question').max(8000, 'At most 8000 characters'),
  personaId: objectId.optional(),
});
