import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;

// Chat categories from the brief (casual, professional, creative, ...). Shared by personas and chats.
export const CATEGORIES = ['general', 'casual', 'professional', 'creative', 'study'];
export const TONES = ['neutral', 'friendly', 'formal', 'concise', 'playful', 'encouraging'];

// A custom bot a person makes: its name, tone and standing instructions become part of the prompt.
// Lumen's own built-in personas live in code (step 7); these are the user-made ones.
const personaSchema = new mongoose.Schema(
  {
    owner: { type: ObjectId, ref: 'User', required: true },
    name: { type: String, required: true, trim: true, minlength: 1, maxlength: 40 },
    emoji: { type: String, trim: true, maxlength: 8, default: '✨' },
    description: { type: String, trim: true, maxlength: 200, default: '' },
    tone: { type: String, enum: TONES, default: 'neutral' },
    instructions: { type: String, trim: true, maxlength: 4000, default: '' },
    category: { type: String, enum: CATEGORIES, default: 'general' },
    // Phase G: a share link (random token) anyone can open to add a copy; null = not shared.
    shareToken: { type: String, default: null },
    // Phase X: creator personas. Published ones appear in the gallery; others add a copy
    // (copiedFrom points back, copies counts them); admins feature the best.
    published: { type: Boolean, default: false },
    publishedAt: { type: Date, default: null },
    featured: { type: Boolean, default: false },
    copiedFrom: { type: ObjectId, ref: 'Persona', default: null },
    copies: { type: Number, default: 0 },
  },
  { timestamps: true },
);

// One "Study buddy" per person, whatever the capitalisation.
personaSchema.index({ owner: 1, name: 1 }, { unique: true, collation: { locale: 'en', strength: 2 } });

personaSchema.index({ published: 1, featured: -1, copies: -1 }, { partialFilterExpression: { published: true } });
personaSchema.index({ copiedFrom: 1 }, { partialFilterExpression: { copiedFrom: { $type: 'objectId' } } });
personaSchema.index({ shareToken: 1 }, { unique: true, partialFilterExpression: { shareToken: { $type: 'string' } } });

export const Persona = mongoose.model('Persona', personaSchema);
