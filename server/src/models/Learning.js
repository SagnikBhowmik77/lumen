// Phase H: learning tools. Notes and to-dos, flashcard decks with spaced repetition (1, 3, 7 days),
// quizzes, a vocabulary builder, "where did I go wrong" checks of a solution photo, and Pomodoro
// focus sessions.
import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;

// Where something was made from: a chat, a document, or typed in by hand.
const sourceSchema = new mongoose.Schema({
  kind: { type: String, enum: ['chat', 'document', 'manual'], default: 'manual' },
  chat: { type: ObjectId, ref: 'Conversation', default: null },
  document: { type: ObjectId, ref: 'Document', default: null },
  name: { type: String, maxlength: 200, default: '' },
}, { _id: false });

const noteSchema = new mongoose.Schema({
  owner: { type: ObjectId, ref: 'User', required: true, index: true },
  source: { type: sourceSchema, default: () => ({}) },
  title: { type: String, trim: true, maxlength: 120, required: true },
  content: { type: String, maxlength: 20_000, default: '' },
  todos: {
    type: [new mongoose.Schema({ text: { type: String, maxlength: 300, required: true }, done: { type: Boolean, default: false } }, { _id: false })],
    default: [],
  },
}, { timestamps: true });

// box 0 = new or forgotten (due now); 1, 2, 3 = next review after 1, 3, 7 days; 4 = learned (due null).
const cardSchema = new mongoose.Schema({
  front: { type: String, maxlength: 500, required: true },
  back: { type: String, maxlength: 1500, required: true },
  box: { type: Number, min: 0, max: 4, default: 0 },
  due: { type: Date, default: () => new Date() },
  reviews: { type: Number, default: 0 },
  lapses: { type: Number, default: 0 },
  lastReviewedAt: { type: Date, default: null },
});

const deckSchema = new mongoose.Schema({
  owner: { type: ObjectId, ref: 'User', required: true, index: true },
  source: { type: sourceSchema, default: () => ({}) },
  title: { type: String, trim: true, maxlength: 120, required: true },
  cards: { type: [cardSchema], default: [], validate: [(v) => v.length <= 200, 'At most 200 cards in a deck'] },
}, { timestamps: true });

const quizSchema = new mongoose.Schema({
  owner: { type: ObjectId, ref: 'User', required: true, index: true },
  source: { type: sourceSchema, default: () => ({}) },
  title: { type: String, trim: true, maxlength: 120, required: true },
  difficulty: { type: String, enum: ['easy', 'medium', 'hard'], default: 'medium' },
  questions: {
    type: [new mongoose.Schema({
      q: { type: String, maxlength: 600, required: true },
      options: { type: [{ type: String, maxlength: 300 }], validate: [(v) => v.length === 4, 'Four options'] },
      answer: { type: Number, min: 0, max: 3, required: true },
      explain: { type: String, maxlength: 800, default: '' },
    }, { _id: false })],
    default: [],
  },
  attempts: {
    type: [new mongoose.Schema({ answers: [Number], score: Number, at: { type: Date, default: Date.now } }, { _id: false })],
    default: [],
  },
}, { timestamps: true });

const vocabSchema = new mongoose.Schema({
  owner: { type: ObjectId, ref: 'User', required: true },
  word: { type: String, trim: true, maxlength: 80, required: true },
  partOfSpeech: { type: String, maxlength: 40, default: '' },
  meaning: { type: String, maxlength: 400, default: '' },
  example: { type: String, maxlength: 400, default: '' },
  // The meaning in the person's own language (Bengali, Hindi, …) when it is not English.
  translation: { type: String, maxlength: 200, default: '' },
  context: { type: String, maxlength: 300, default: '' },
  box: { type: Number, min: 0, max: 4, default: 0 },
  due: { type: Date, default: () => new Date() },
  reviews: { type: Number, default: 0 },
}, { timestamps: true });
vocabSchema.index({ owner: 1, word: 1 }, { unique: true, collation: { locale: 'en', strength: 2 } });

const checkSchema = new mongoose.Schema({
  owner: { type: ObjectId, ref: 'User', required: true, index: true },
  problem: { type: String, maxlength: 1000, default: '' },
  steps: {
    type: [new mongoose.Schema({ text: { type: String, maxlength: 600 }, ok: Boolean, note: { type: String, maxlength: 600, default: '' } }, { _id: false })],
    default: [],
  },
  firstMistake: { type: Number, default: -1 },
  correctAnswer: { type: String, maxlength: 600, default: '' },
  summary: { type: String, maxlength: 800, default: '' },
  tip: { type: String, maxlength: 400, default: '' },
}, { timestamps: true });

const sessionSchema = new mongoose.Schema({
  owner: { type: ObjectId, ref: 'User', required: true },
  minutes: { type: Number, min: 1, max: 180, required: true },
  label: { type: String, trim: true, maxlength: 80, default: '' },
  // The day it was finished on, in the app's time zone ('YYYY-MM-DD'), for daily totals and streaks.
  day: { type: String, required: true },
}, { timestamps: true });
sessionSchema.index({ owner: 1, day: 1 });

export const StudyNote = mongoose.model('StudyNote', noteSchema);
export const Deck = mongoose.model('Deck', deckSchema);
export const Quiz = mongoose.model('Quiz', quizSchema);
export const VocabWord = mongoose.model('VocabWord', vocabSchema);
export const SolutionCheck = mongoose.model('SolutionCheck', checkSchema);
export const StudySession = mongoose.model('StudySession', sessionSchema);
