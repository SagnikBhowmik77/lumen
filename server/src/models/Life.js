// Phase U: personal life tools. Money (expenses by chat, monthly budgets), habits with check-ins,
// trip plans with a budget, and medicine reminders (reminders only: no medical advice).
// Money is kept in paise (whole numbers), dates as 'YYYY-MM-DD' in India's time.
import mongoose from 'mongoose';

const { ObjectId, Mixed } = mongoose.Schema.Types;
const DAY = { type: String, match: /^\d{4}-\d{2}-\d{2}$/, required: true };
const TIME = { type: String, match: /^([01]\d|2[0-3]):[0-5]\d$/ };
export const EXPENSE_CATEGORIES = ['food', 'groceries', 'travel', 'shopping', 'bills', 'rent', 'health', 'education', 'entertainment', 'gifts', 'other'];

const expenseSchema = new mongoose.Schema({
  user: { type: ObjectId, ref: 'User', required: true },
  amount: { type: Number, min: 1, max: 100_000_000_00, required: true }, // paise
  category: { type: String, enum: EXPENSE_CATEGORIES, default: 'other' },
  note: { type: String, trim: true, maxlength: 120, default: '' },
  date: DAY,
  trip: { type: ObjectId, ref: 'Trip', default: null },
}, { timestamps: true });
expenseSchema.index({ user: 1, date: -1 });

const budgetSchema = new mongoose.Schema({
  user: { type: ObjectId, ref: 'User', required: true },
  category: { type: String, enum: ['total', ...EXPENSE_CATEGORIES], required: true },
  amount: { type: Number, min: 100, max: 100_000_000_00, required: true }, // paise a month
  alerted: { type: [String], default: [] }, // e.g. '2026-11:80', '2026-11:100'
}, { timestamps: true });
budgetSchema.index({ user: 1, category: 1 }, { unique: true });

const habitSchema = new mongoose.Schema({
  user: { type: ObjectId, ref: 'User', required: true, index: true },
  name: { type: String, trim: true, minlength: 1, maxlength: 60, required: true },
  emoji: { type: String, maxlength: 8, default: '✅' },
  remindAt: { ...TIME, default: null },
  archived: { type: Boolean, default: false },
}, { timestamps: true });

const habitCheckSchema = new mongoose.Schema({
  habit: { type: ObjectId, ref: 'Habit', required: true },
  user: { type: ObjectId, ref: 'User', required: true },
  date: DAY,
}, { timestamps: true });
habitCheckSchema.index({ habit: 1, date: 1 }, { unique: true });
habitCheckSchema.index({ user: 1, date: -1 });

const tripSchema = new mongoose.Schema({
  user: { type: ObjectId, ref: 'User', required: true, index: true },
  destination: { type: String, trim: true, maxlength: 80, required: true },
  from: { type: String, trim: true, maxlength: 80, default: '' },
  startDate: { type: String, match: /^\d{4}-\d{2}-\d{2}$/, default: null },
  days: { type: Number, min: 1, max: 21, required: true },
  people: { type: Number, min: 1, max: 20, default: 1 },
  budget: { type: Number, min: 100, required: true }, // paise, whole trip
  style: { type: String, enum: ['budget', 'comfort', 'luxury'], default: 'comfort' },
  interests: { type: String, maxlength: 200, default: '' },
  plan: { type: Mixed, default: {} },
}, { timestamps: true });

const medicineSchema = new mongoose.Schema({
  user: { type: ObjectId, ref: 'User', required: true, index: true },
  name: { type: String, trim: true, minlength: 1, maxlength: 80, required: true },
  dose: { type: String, trim: true, maxlength: 80, default: '' }, // as the doctor wrote it, e.g. "1 tablet after food"
  times: { type: [TIME], default: [] },
  startDate: DAY,
  endDate: { type: String, match: /^\d{4}-\d{2}-\d{2}$/, default: null },
  notes: { type: String, trim: true, maxlength: 200, default: '' },
  paused: { type: Boolean, default: false },
}, { timestamps: true });

const medicineLogSchema = new mongoose.Schema({
  medicine: { type: ObjectId, ref: 'Medicine', required: true },
  user: { type: ObjectId, ref: 'User', required: true },
  date: DAY,
  time: { ...TIME, required: true },
}, { timestamps: true });
medicineLogSchema.index({ medicine: 1, date: 1, time: 1 }, { unique: true });

export const Expense = mongoose.model('Expense', expenseSchema);
export const Budget = mongoose.model('Budget', budgetSchema);
export const Habit = mongoose.model('Habit', habitSchema);
export const HabitCheck = mongoose.model('HabitCheck', habitCheckSchema);
export const Trip = mongoose.model('Trip', tripSchema);
export const Medicine = mongoose.model('Medicine', medicineSchema);
export const MedicineLog = mongoose.model('MedicineLog', medicineLogSchema);
