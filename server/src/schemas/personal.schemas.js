import { z } from 'zod';
import { CATEGORIES, TONES } from '../models/index.js';
import { objectId } from './auth.schemas.js';

export const idParams = z.object({ id: objectId });
export const builtInParams = z.object({ key: z.string().trim().min(1).max(30) });

const persona = {
  name: z.string().trim().min(1, 'Give the persona a name').max(40, 'At most 40 characters'),
  emoji: z.string().trim().min(1).max(8, 'One emoji'),
  description: z.string().trim().max(200, 'At most 200 characters'),
  tone: z.enum(TONES),
  instructions: z.string().trim().max(4000, 'At most 4000 characters'),
  category: z.enum(CATEGORIES),
};

export const createPersonaSchema = z.object(persona).partial().required({ name: true }).strict();
export const updatePersonaSchema = z.object(persona).partial().strict()
  .refine((b) => Object.keys(b).length > 0, 'Send at least one change');

export const memorySchema = z.object({
  text: z.string().trim().min(1, 'Write what to remember').max(500, 'At most 500 characters'),
  // Phase I: an end date (null = remember until deleted), and memories this one replaces.
  expiresAt: z.coerce.date().nullable().optional(),
  replaces: z.array(objectId).max(5).optional(),
}).strict();
