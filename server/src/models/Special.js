// Phase W: special modes. Which mode is on lives in User.settings.special (so every reply and
// screen can see it); what each mode needs to keep lives here.
//   KidsLock: the parent PIN that leaves kids mode (bcrypt hash; 5 wrong tries lock it for 15 min).
//   ExamPlan: the exam (name, start and end, when to leave, topics), its checklist and the
//     one-page revision sheet.
//   Story: bedtime stories made for a child (kept to the last 100).
import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;

const kidsLockSchema = new mongoose.Schema({
  user: { type: ObjectId, ref: 'User', required: true, unique: true },
  pinHash: { type: String, required: true, select: false },
  tries: { type: Number, default: 0 },
  lockedUntil: { type: Date, default: null },
}, { timestamps: true });

const examPlanSchema = new mongoose.Schema({
  user: { type: ObjectId, ref: 'User', required: true, unique: true },
  name: { type: String, trim: true, maxlength: 100, required: true },
  subject: { type: String, trim: true, maxlength: 100, default: '' },
  startsAt: { type: Date, required: true },
  endsAt: { type: Date, required: true },
  leaveAt: { type: Date, default: null },
  topics: { type: [{ type: String, trim: true, maxlength: 120 }], default: [] },
  language: { type: String, enum: ['en', 'bn', 'hi'], default: 'en' },
  checklist: { type: [new mongoose.Schema({ text: { type: String, maxlength: 120 }, done: { type: Boolean, default: false } }, { _id: false })], default: [] },
  sheet: { text: { type: String, default: '' }, madeAt: { type: Date, default: null } },
}, { timestamps: true });

const storySchema = new mongoose.Schema({
  user: { type: ObjectId, ref: 'User', required: true },
  title: { type: String, trim: true, maxlength: 120, required: true },
  text: { type: String, maxlength: 8000, required: true },
  about: { type: String, trim: true, maxlength: 200, default: '' },
  language: { type: String, enum: ['en', 'bn', 'hi'], default: 'en' },
  minutes: { type: Number, default: 5 },
}, { timestamps: true });
storySchema.index({ user: 1, createdAt: -1 });

export const KidsLock = mongoose.model('KidsLock', kidsLockSchema);
export const ExamPlan = mongoose.model('ExamPlan', examPlanSchema);
export const Story = mongoose.model('Story', storySchema);
