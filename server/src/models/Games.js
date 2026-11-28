// Phase V: games in group rooms, and the daily challenge everyone plays.
//   Game: one live game per room at a time. `state` holds what the kind needs, including what must
//   stay secret until it is revealed (quiz answers, riddle answers, the 20 Questions secret); the
//   service never sends it as it is. `version` lets moves from many people land one at a time.
//   DailyChallenge: one multiple-choice puzzle a day (India's date), in English, Bengali and Hindi.
//   DailyAnswer: who opened it when, and what they answered (for the leaderboard).
import mongoose from 'mongoose';

const { ObjectId, Mixed } = mongoose.Schema.Types;
export const GAME_KINDS = ['quiz', 'riddles', 'wordchain', 'antakshari', 'twenty', 'dungeon', 'whosaid'];

const gameSchema = new mongoose.Schema({
  chat: { type: ObjectId, ref: 'Conversation', required: true },
  kind: { type: String, enum: GAME_KINDS, required: true },
  host: { type: ObjectId, ref: 'User', required: true },
  status: { type: String, enum: ['active', 'ended'], default: 'active' },
  language: { type: String, enum: ['en', 'bn', 'hi'], default: 'en' },
  topic: { type: String, trim: true, maxlength: 120, default: '' },
  state: { type: Mixed, default: {} },
  scores: { type: [new mongoose.Schema({ user: { type: ObjectId, ref: 'User' }, name: String, points: { type: Number, default: 0 } }, { _id: false })], default: [] },
  // What happened, newest last (kept to the last 150 moves).
  log: { type: [new mongoose.Schema({ at: Date, user: { type: ObjectId, ref: 'User', default: null }, name: String, text: String, ok: Boolean, note: String }, { _id: false })], default: [] },
  version: { type: Number, default: 0 },
  endedAt: { type: Date, default: null },
}, { timestamps: true, minimize: false });
gameSchema.index({ chat: 1, createdAt: -1 });
gameSchema.index({ chat: 1 }, { unique: true, partialFilterExpression: { status: 'active' }, name: 'one_active_game_per_chat' });

const dailyText = new mongoose.Schema({ question: String, options: [String], explanation: String }, { _id: false });
const dailyChallengeSchema = new mongoose.Schema({
  date: { type: String, match: /^\d{4}-\d{2}-\d{2}$/, required: true, unique: true },
  kind: { type: String, required: true },
  answer: { type: Number, min: 0, max: 3, required: true },
  text: { en: dailyText, bn: dailyText, hi: dailyText },
}, { timestamps: true });

const dailyAnswerSchema = new mongoose.Schema({
  date: { type: String, match: /^\d{4}-\d{2}-\d{2}$/, required: true },
  user: { type: ObjectId, ref: 'User', required: true },
  openedAt: { type: Date, required: true },
  choice: { type: Number, min: 0, max: 3, default: null },
  correct: { type: Boolean, default: null },
  ms: { type: Number, default: null }, // from opening it to answering
  answeredAt: { type: Date, default: null },
}, { timestamps: true });
dailyAnswerSchema.index({ date: 1, user: 1 }, { unique: true });
dailyAnswerSchema.index({ user: 1, date: -1 });
dailyAnswerSchema.index({ date: 1, correct: 1, ms: 1 });

export const Game = mongoose.model('Game', gameSchema);
export const DailyChallenge = mongoose.model('DailyChallenge', dailyChallengeSchema);
export const DailyAnswer = mongoose.model('DailyAnswer', dailyAnswerSchema);
