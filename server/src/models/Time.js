// Phase I: memory and time. A history of what Lumen remembered (the memory timeline), messages
// booked for later ("message me on Friday"), sealed letters to your future self, daily digests,
// and a private mood journal (its text encrypted at rest).
import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;

// What happened to a memory, for the timeline. When a memory is deleted, its text is wiped from
// every event (the person asked Lumen to forget it); "Forget everything" deletes the events too.
const memoryEventSchema = new mongoose.Schema({
  user: { type: ObjectId, ref: 'User', required: true },
  memory: { type: ObjectId, ref: 'Memory', default: null },
  kind: { type: String, enum: ['added', 'edited', 'replaced', 'expired', 'deleted'], required: true },
  text: { type: String, maxlength: 500, default: '' },
  oldText: { type: String, maxlength: 500, default: '' },
  source: { type: String, enum: ['chat', 'manual', 'system'], default: 'manual' },
  conversation: { type: ObjectId, ref: 'Conversation', default: null },
}, { timestamps: true });
memoryEventSchema.index({ user: 1, createdAt: -1 });

const futureMessageSchema = new mongoose.Schema({
  user: { type: ObjectId, ref: 'User', required: true, index: true },
  // The chat it is delivered into (null = a "⏰ Reminders" chat is made when it is due).
  chat: { type: ObjectId, ref: 'Conversation', default: null },
  text: { type: String, trim: true, maxlength: 500, required: true },
  deliverAt: { type: Date, required: true },
  status: { type: String, enum: ['pending', 'sent', 'cancelled'], default: 'pending' },
  message: { type: ObjectId, ref: 'Message', default: null },
  sentAt: { type: Date, default: null },
}, { timestamps: true });

const letterSchema = new mongoose.Schema({
  user: { type: ObjectId, ref: 'User', required: true, index: true },
  text: { type: String, maxlength: 10_000, required: true },
  deliverAt: { type: Date, required: true },
  deliveredAt: { type: Date, default: null },
  openedAt: { type: Date, default: null },
}, { timestamps: true });

const digestSchema = new mongoose.Schema({
  user: { type: ObjectId, ref: 'User', required: true },
  day: { type: String, required: true },
  items: {
    type: [new mongoose.Schema({ icon: String, text: { type: String, maxlength: 400 }, url: { type: String, maxlength: 300, default: '' } }, { _id: false })],
    default: [],
  },
}, { timestamps: true });
digestSchema.index({ user: 1, day: -1 }, { unique: true });

const journalSchema = new mongoose.Schema({
  user: { type: ObjectId, ref: 'User', required: true },
  mood: { type: Number, min: 1, max: 5, required: true },
  // The note, AES-256-GCM encrypted with the server secret. Never sent to the AI.
  cipher: { type: String, default: '' },
  tags: { type: [{ type: String, maxlength: 30 }], default: [] },
  day: { type: String, required: true },
}, { timestamps: true });
journalSchema.index({ user: 1, createdAt: -1 });

export const MemoryEvent = mongoose.model('MemoryEvent', memoryEventSchema);
export const FutureMessage = mongoose.model('FutureMessage', futureMessageSchema);
export const Letter = mongoose.model('Letter', letterSchema);
export const Digest = mongoose.model('Digest', digestSchema);
export const JournalEntry = mongoose.model('JournalEntry', journalSchema);
