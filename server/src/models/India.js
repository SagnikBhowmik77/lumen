// Phase T: built for India. Form and crop-photo guides (what the AI read from a photo), official
// letters (RTI and others), festival / exam reminders, and the weekly check of scheme links.
import mongoose from 'mongoose';

const { ObjectId, Mixed } = mongoose.Schema.Types;
const LANGS = ['en', 'bn', 'hi'];

const photoGuideSchema = new mongoose.Schema({
  user: { type: ObjectId, ref: 'User', required: true, index: true },
  kind: { type: String, enum: ['form', 'crop'], required: true },
  title: { type: String, trim: true, maxlength: 160, default: '' },
  language: { type: String, enum: LANGS, default: 'en' },
  upload: { type: ObjectId, ref: 'Upload', default: null },
  result: { type: Mixed, default: {} },
}, { timestamps: true });

export const LETTER_KINDS = ['rti', 'complaint', 'police', 'bank', 'school', 'employer', 'consumer', 'utility', 'other'];
const officialLetterSchema = new mongoose.Schema({
  user: { type: ObjectId, ref: 'User', required: true, index: true },
  kind: { type: String, enum: LETTER_KINDS, required: true },
  language: { type: String, enum: LANGS, default: 'en' },
  title: { type: String, trim: true, maxlength: 160, default: '' },
  body: { type: String, maxlength: 20_000, default: '' },
}, { timestamps: true });

const indiaReminderSchema = new mongoose.Schema({
  user: { type: ObjectId, ref: 'User', required: true, index: true },
  kind: { type: String, enum: ['festival', 'exam'], required: true },
  title: { type: String, trim: true, minlength: 1, maxlength: 120, required: true },
  date: { type: String, match: /^\d{4}-\d{2}-\d{2}$/, required: true }, // the day, in India
  daysBefore: { type: [Number], default: [1] },
}, { timestamps: true });
indiaReminderSchema.index({ user: 1, kind: 1, title: 1, date: 1 }, { unique: true });

const schemeLinkSchema = new mongoose.Schema({
  url: { type: String, required: true, unique: true, maxlength: 300 },
  ok: { type: Boolean, default: true },
  status: { type: String, maxlength: 120, default: '' },
  checkedAt: { type: Date, default: null },
}, { timestamps: true });

export const PhotoGuide = mongoose.model('PhotoGuide', photoGuideSchema);
export const OfficialLetter = mongoose.model('OfficialLetter', officialLetterSchema);
export const IndiaReminder = mongoose.model('IndiaReminder', indiaReminderSchema);
export const SchemeLink = mongoose.model('SchemeLink', schemeLinkSchema);
