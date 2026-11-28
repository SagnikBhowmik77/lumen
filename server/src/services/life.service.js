// Phase U: personal life tools.
//   Money: "spent 250 on lunch" or "অটো ৬০ গতকাল" is read by rules first (English, Bengali,
//     Hindi; ₹, Rs, টাকা, रुपये; Bengali / Devanagari digits); the AI is asked only when the rules
//     cannot read it. Questions ("how much on food this month?") are answered from the person's
//     own numbers, not guessed. Monthly budgets warn at 80% and 100%.
//   Habits: daily check-ins, streaks, an optional daily reminder (skipped once checked in).
//   Trips: an AI plan whose budget the server adds up and compares with the person's budget.
//   Gifts: AI ideas inside a price range.
//   Medicines: reminders at the times the person enters, and a "taken" log. No AI and no medical
//     advice: Lumen never suggests a medicine or a dose.
import { config } from '../config.js';
import { HttpError } from '../errors.js';
import { getProvider } from '../ai/provider.js';
import { Budget, Expense, EXPENSE_CATEGORIES, Habit, HabitCheck, Medicine, MedicineLog, Trip } from '../models/index.js';
import { firstJson } from './trust.service.js';
import { reserveMessage, recordReply, releaseMessage } from './usage.service.js';
import { notify } from './notification.service.js';
import { cancelJobs, scheduleJob } from './jobs.service.js';
import './jobKinds.js';

const DAY_MS = 86_400_000;
const LANG = { en: 'English', bn: 'Bengali (বাংলা)', hi: 'Hindi (हिन्दी)' };
export const MEDICINE_NOTE = 'Lumen only reminds you. It does not give medical advice: follow your doctor\'s prescription, and ask your doctor or pharmacist about doses, side effects or missed doses.';
const clip = (t, n) => { const s = String(t ?? '').trim(); return s.length > n ? `${s.slice(0, n - 10)}…` : s; };
export const rupees = (paise) => `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const tz = () => config.timeZone;
export const todayIST = (now = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: tz() }).format(now);
const shiftDay = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
const at = (day, hhmm) => new Date(`${day}T${hhmm}:00+05:30`);

let fetcher = (...a) => fetch(...a);
export function __setLifeFetch(fn) { fetcher = fn ?? ((...a) => fetch(...a)); }

async function ask(user, { system, text, fast = true, maxOutputTokens = 3000 }) {
  const { day } = await reserveMessage(user);
  try {
    const r = await getProvider().streamChat({ user, fast, maxOutputTokens, system, turns: [{ role: 'user', text }] });
    await recordReply(user, day, r.usage ?? {});
    return r.text;
  } catch (err) {
    await releaseMessage(user, day, { failed: true });
    throw err;
  }
}

// ---------------------------------------------------------------------------------------------
// Money: reading what people type

const WORDS = {
  food: ['lunch', 'dinner', 'breakfast', 'snack', 'snacks', 'tea', 'chai', 'coffee', 'food', 'restaurant', 'swiggy', 'zomato', 'pizza', 'biryani', 'momo', 'momos', 'meal', 'tiffin', 'canteen',
    'খাবার', 'চা', 'টিফিন', 'খাওয়া', 'বিরিয়ানি', 'खाना', 'चाय', 'नाश्ता', 'नाश्ते', 'लंच', 'डिनर'],
  groceries: ['grocery', 'groceries', 'vegetables', 'veggies', 'fruit', 'fruits', 'milk', 'rice', 'dal', 'atta', 'oil', 'eggs', 'bazar', 'bazaar', 'blinkit', 'zepto', 'bigbasket',
    'বাজার', 'সবজি', 'দুধ', 'চাল', 'ডাল', 'ডিম', 'सब्जी', 'दूध', 'चावल', 'दाल', 'किराना', 'राशन'],
  travel: ['bus', 'auto', 'taxi', 'uber', 'ola', 'rapido', 'metro', 'train', 'fuel', 'petrol', 'diesel', 'cab', 'rickshaw', 'toto', 'flight', 'parking', 'toll',
    'অটো', 'বাস', 'ট্রেন', 'মেট্রো', 'ট্যাক্সি', 'পেট্রোল', 'টোটো', 'রিকশা', 'রিক্সা', 'উবার', 'ক্যাব',
    'ऑटो', 'बस', 'ट्रेन', 'मेट्रो', 'पेट्रोल', 'टैक्सी', 'रिक्शा', 'रिक्सा', 'कैब'],
  shopping: ['shopping', 'clothes', 'shirt', 'shoes', 'saree', 'kurta', 'amazon', 'flipkart', 'myntra', 'meesho', 'jeans', 'bag', 'জামা', 'শাড়ি', 'জুতো', 'কাপড়', 'कपड़े', 'जूते', 'साड़ी'],
  bills: ['bill', 'electricity', 'recharge', 'wifi', 'internet', 'broadband', 'gas', 'cylinder', 'water', 'dth', 'phone', 'mobile', 'emi', 'বিল', 'রিচার্জ', 'বিদ্যুৎ', 'गैस', 'बिल', 'रिचार्ज', 'बिजली'],
  rent: ['rent', 'pg', 'hostel', 'বাড়িভাড়া', 'ঘরভাড়া', 'किराया'],
  health: ['medicine', 'medicines', 'doctor', 'pharmacy', 'chemist', 'hospital', 'clinic', 'tablets', 'ওষুধ', 'ডাক্তার', 'दवा', 'दवाई', 'डॉक्टर'],
  education: ['books', 'book', 'course', 'fees', 'fee', 'tuition', 'coaching', 'exam', 'stationery', 'pen', 'বই', 'টিউশন', 'ফি', 'किताब', 'फीस', 'ट्यूशन'],
  entertainment: ['movie', 'movies', 'cinema', 'netflix', 'hotstar', 'spotify', 'game', 'games', 'concert', 'outing', 'সিনেমা', 'सिनेमा', 'फिल्म'],
  gifts: ['gift', 'gifts', 'present', 'উপহার', 'গিফট', 'तोहफा', 'गिफ्ट'],
};
const FILLER = /\b(i|spent|spend|paid|pay|bought|buy|for|on|of|the|a|an|rs|inr|rupees?|today|yesterday|aaj|kal|rupaiye|me|mein|ka|ki|ke)\b|খরচ|দিলাম|করলাম|কিনলাম|আজ|গতকাল|টাকা|খরচা|किया|दिए|दिया|आज|कल|रुपये|रुपए|में|का|की|के|₹|\/-/gi;
const toAscii = (s) => s.replace(/[০-৯]/g, (d) => String('০১২৩৪৫৬৭৮৯'.indexOf(d))).replace(/[०-९]/g, (d) => String('०१२३४५६७८९'.indexOf(d)));
const AMOUNT = /(\d{1,3}(?:,\d{2,3})+|\d+)(?:\.(\d{1,2}))?(\s*k\b)?/gi;
const QUESTION = /\?|^\s*(how|what|show|total|kitna|kitne|কত|কতো|মোট|कितना|कितने|कुल)/i;

function categoryOf(text) {
  const t = text.toLowerCase();
  for (const [cat, words] of Object.entries(WORDS)) {
    if (words.some((w) => (/^[a-z]+$/.test(w) ? new RegExp(`\\b${w}\\b`).test(t) : t.includes(w)))) return cat;
  }
  return 'other';
}

// One piece like "spent 250 on lunch yesterday" → { amount (paise), category, note, date } or null.
function readOne(piece, today) {
  const text = toAscii(piece);
  const amounts = [...text.matchAll(AMOUNT)];
  if (amounts.length !== 1) return null;
  const m = amounts[0];
  let paise = Math.round(Number(m[1].replace(/,/g, '')) * 100 + Number((m[2] ?? '0').padEnd(2, '0')));
  if (m[3]) paise *= 1000;
  if (!paise || paise > 100_000_000_00) return null;
  const date = /\b(yesterday|kal)\b|গতকাল|कल/i.test(text) ? shiftDay(today, -1) : today;
  const note = clip(text.replace(m[0], ' ').replace(FILLER, ' ').replace(/[^\p{L}\p{M}\p{N}\s&'-]/gu, ' ').replace(/\s+/g, ' ').trim(), 110);
  return { amount: paise, category: categoryOf(text), note, date };
}

// "lunch 200, auto 60 and tea 20" → three expenses, or null when the rules cannot read it.
export function readExpenses(text, today = todayIST()) {
  if (QUESTION.test(text)) return null;
  // A comma before a digit is part of the amount (1,250 or 1,00,000), not a new item.
  const pieces = toAscii(text).split(/,(?!\d)|;|\n|\band\b|&|\+|\sও\s|\sআর\s|\sऔर\s/i).map((p) => p.trim()).filter(Boolean);
  const items = pieces.map((p) => readOne(p, today));
  return items.length && items.every(Boolean) ? items : null;
}

// "how much on food this month?" → { period, category } or null.
const ABOUT_MONEY = /spen[dt]|kharch|expense|total|money|cost|budget|খরচ|টাকা|খরচা|খর্চ|खर्च|खर्चा|रुपये|पैसे|बजट/i;
export function readQuestion(text) {
  if (!QUESTION.test(text)) return null;
  const t = toAscii(text).toLowerCase();
  // "what a lovely day" is not about money: a question needs a money word or a spending category.
  if (!ABOUT_MONEY.test(t) && categoryOf(t) === 'other') return null;
  const period = /\btoday\b|\baaj\b|আজ|आज/.test(t) ? 'today'
    : /yesterday|\bkal\b|গতকাল|कल/.test(t) ? 'yesterday'
      : /\bweek\b|সপ্তাহ|হপ্তা|हफ्ते|सप्ताह/.test(t) ? 'week'
        : /last month|previous month|গত মাস|पिछले महीने/.test(t) ? 'lastMonth' : 'month';
  const category = categoryOf(t);
  return { period, category: category === 'other' && !/\bother\b/.test(t) ? '' : category };
}

function rangeOf(period, today = todayIST()) {
  if (period === 'today') return { from: today, to: today, label: 'Today' };
  if (period === 'yesterday') { const d = shiftDay(today, -1); return { from: d, to: d, label: 'Yesterday' }; }
  if (period === 'week') return { from: shiftDay(today, -6), to: today, label: 'The last 7 days' };
  const [y, mo] = today.split('-').map(Number);
  if (period === 'lastMonth') {
    const py = mo === 1 ? y - 1 : y; const pm = mo === 1 ? 12 : mo - 1;
    const m = `${py}-${String(pm).padStart(2, '0')}`;
    return { from: `${m}-01`, to: `${m}-31`, label: 'Last month' };
  }
  return { from: `${today.slice(0, 7)}-01`, to: today, label: 'This month' };
}

async function totals(user, { from, to }) {
  const rows = await Expense.aggregate([
    { $match: { user: user._id, date: { $gte: from, $lte: to } } },
    { $group: { _id: '$category', amount: { $sum: '$amount' }, count: { $sum: 1 } } },
    { $sort: { amount: -1 } },
  ]);
  return { total: rows.reduce((a, r) => a + r.amount, 0), count: rows.reduce((a, r) => a + r.count, 0), byCategory: rows.map((r) => ({ category: r._id, amount: r.amount, count: r.count })) };
}

const label = (c) => c[0].toUpperCase() + c.slice(1);
async function answer(user, q) {
  const range = rangeOf(q.period);
  const t = await totals(user, range);
  if (q.category) {
    const row = t.byCategory.find((r) => r.category === q.category);
    return row ? `${range.label}, ${label(q.category)}: ${rupees(row.amount)} (${row.count} ${row.count === 1 ? 'entry' : 'entries'}).` : `${range.label}, nothing spent on ${q.category}.`;
  }
  if (!t.count) return `${range.label}: nothing recorded yet.`;
  return `${range.label}: ${rupees(t.total)} in all — ${t.byCategory.slice(0, 6).map((r) => `${label(r.category)} ${rupees(r.amount)}`).join(', ')}.`;
}

const serializeExpense = (e) => ({ id: String(e._id), amount: e.amount, category: e.category, note: e.note, date: e.date, tripId: e.trip ? String(e.trip) : null });

async function budgetAlerts(user, items) {
  const month = todayIST().slice(0, 7);
  if (!items.some((i) => i.date.startsWith(month))) return;
  const cats = ['total', ...new Set(items.filter((i) => i.date.startsWith(month)).map((i) => i.category))];
  const budgets = await Budget.find({ user: user._id, category: { $in: cats } });
  if (!budgets.length) return;
  const t = await totals(user, rangeOf('month'));
  for (const b of budgets) {
    const spent = b.category === 'total' ? t.total : t.byCategory.find((r) => r.category === b.category)?.amount ?? 0;
    for (const level of [100, 80]) {
      const key = `${month}:${level}`;
      if (spent >= (b.amount * level) / 100 && !b.alerted.includes(key)) {
        b.alerted.push(key, ...(level === 100 && !b.alerted.includes(`${month}:80`) ? [`${month}:80`] : []));
        await b.save();
        const what = b.category === 'total' ? 'monthly' : b.category;
        await notify(user, { kind: 'money', title: level === 100 ? `💸 Over your ${what} budget` : `💸 80% of your ${what} budget used`, body: `${rupees(spent)} of ${rupees(b.amount)} this month`, url: '/life?tab=money' });
        break;
      }
    }
  }
}

async function saveExpenses(user, items, tripId = null) {
  const docs = await Expense.insertMany(items.map((i) => ({ user: user._id, ...i, trip: tripId })));
  await budgetAlerts(user, items);
  return docs.map(serializeExpense);
}

// The money chat: one line in, a reply (and any saved expenses) out.
export async function moneyChat(user, { text }) {
  const today = todayIST();
  const items = readExpenses(text, today);
  if (items) {
    const saved = await saveExpenses(user, items);
    return { reply: `Saved ${saved.map((e) => `${rupees(e.amount)} ${e.note || e.category} (${e.category}${e.date !== today ? `, ${e.date}` : ''})`).join('; ')}.`, saved, usedAi: false };
  }
  const q = readQuestion(text);
  if (q) return { reply: await answer(user, q), saved: [], usedAi: false };
  // The rules could not read it: ask the AI to (one message of the daily limit).
  const raw = await ask(user, {
    system: 'You turn short notes about money into JSON. Reply with one JSON object only.',
    text: `Today is ${today}. The person wrote (it may be in English, Bengali or Hindi): "${clip(text, 400)}"
If it records spending, reply {"kind": "expense", "items": [{"amount": rupees as a number, "category": one of ${EXPENSE_CATEGORIES.join(' | ')}, "note": "a few words", "date": "YYYY-MM-DD"}]}.
If it asks about their spending, reply {"kind": "question", "period": "today | yesterday | week | month | lastMonth", "category": "one of the categories, or empty"}.
Otherwise reply {"kind": "none"}. Never invent an amount that is not written.`,
  });
  const j = firstJson(raw) ?? {};
  if (j.kind === 'expense') {
    const ok = (Array.isArray(j.items) ? j.items : []).map((i) => ({
      amount: Math.round(Number(i.amount) * 100), category: EXPENSE_CATEGORIES.includes(i.category) ? i.category : 'other',
      note: clip(i.note, 110), date: /^\d{4}-\d{2}-\d{2}$/.test(i.date) && i.date <= today && i.date >= shiftDay(today, -366) ? i.date : today,
    })).filter((i) => Number.isFinite(i.amount) && i.amount > 0 && i.amount <= 100_000_000_00).slice(0, 10);
    if (ok.length) {
      const saved = await saveExpenses(user, ok);
      return { reply: `Saved ${saved.map((e) => `${rupees(e.amount)} ${e.note || e.category} (${e.category})`).join('; ')}.`, saved, usedAi: true };
    }
  }
  if (j.kind === 'question') {
    return { reply: await answer(user, { period: ['today', 'yesterday', 'week', 'month', 'lastMonth'].includes(j.period) ? j.period : 'month', category: EXPENSE_CATEGORIES.includes(j.category) ? j.category : '' }), saved: [], usedAi: true };
  }
  return { reply: 'I could not find an amount there. Try "spent 250 on lunch" or "how much on food this month?"', saved: [], usedAi: true };
}

export async function addExpense(user, { amount, category, note = '', date = todayIST(), tripId = null }) {
  if (date > todayIST()) throw new HttpError(400, 'future_date', 'That date has not come yet');
  if (tripId && !(await Trip.exists({ _id: tripId, user: user._id }))) throw new HttpError(404, 'trip_not_found', 'That trip does not exist');
  return (await saveExpenses(user, [{ amount: Math.round(amount * 100), category, note, date }], tripId))[0];
}

export async function updateExpense(user, id, patch) {
  const $set = { ...(patch.amount !== undefined && { amount: Math.round(patch.amount * 100) }), ...(patch.category && { category: patch.category }), ...(patch.note !== undefined && { note: patch.note }), ...(patch.date && { date: patch.date }) };
  const e = await Expense.findOneAndUpdate({ _id: id, user: user._id }, { $set }, { returnDocument: 'after', runValidators: true });
  if (!e) throw new HttpError(404, 'expense_not_found', 'That expense does not exist');
  return serializeExpense(e);
}
export async function deleteExpense(user, id) {
  const r = await Expense.deleteOne({ _id: id, user: user._id });
  if (!r.deletedCount) throw new HttpError(404, 'expense_not_found', 'That expense does not exist');
}
export async function listExpenses(user, { month }) {
  return (await Expense.find({ user: user._id, date: { $gte: `${month}-01`, $lte: `${month}-31` } }).sort({ date: -1, createdAt: -1 }).limit(500)).map(serializeExpense);
}

export async function moneySummary(user, { month }) {
  const range = { from: `${month}-01`, to: `${month}-31` };
  const t = await totals(user, range);
  const byDay = await Expense.aggregate([
    { $match: { user: user._id, date: { $gte: range.from, $lte: range.to } } },
    { $group: { _id: '$date', amount: { $sum: '$amount' } } }, { $sort: { _id: 1 } },
  ]);
  const budgets = await Budget.find({ user: user._id }).lean();
  return {
    month, total: t.total, count: t.count, byCategory: t.byCategory, byDay: byDay.map((d) => ({ date: d._id, amount: d.amount })),
    budgets: budgets.map((b) => ({ category: b.category, amount: b.amount, spent: b.category === 'total' ? t.total : t.byCategory.find((r) => r.category === b.category)?.amount ?? 0 })),
  };
}

export async function setBudget(user, { category, amount }) {
  if (!amount) { await Budget.deleteOne({ user: user._id, category }); return null; }
  const b = await Budget.findOneAndUpdate({ user: user._id, category }, { $set: { amount: Math.round(amount * 100) } }, { upsert: true, returnDocument: 'after' });
  return { category: b.category, amount: b.amount };
}

export async function exportCsv(user, { month }) {
  const rows = await Expense.find({ user: user._id, date: { $gte: `${month}-01`, $lte: `${month}-31` } }).sort({ date: 1 }).lean();
  const esc = (v) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  // A note starting with = + - @ would run as a formula in a spreadsheet.
  const safe = (v) => esc(/^[=+\-@]/.test(String(v)) ? `'${v}` : v);
  return ['Date,Category,Amount (₹),Note', ...rows.map((r) => [r.date, r.category, (r.amount / 100).toFixed(2), safe(r.note)].join(','))].join('\n');
}

// ---------------------------------------------------------------------------------------------
// Habits

function nextTime(hhmm, now = new Date()) {
  const today = todayIST(now);
  const t = at(today, hhmm);
  return t > new Date(now.getTime() + 30_000) ? t : at(shiftDay(today, 1), hhmm);
}

async function bookHabit(h) {
  await cancelJobs({ uniqueKey: `habit:${h._id}` });
  if (h.remindAt && !h.archived) await scheduleJob('habit-reminder', nextTime(h.remindAt), { id: String(h._id) }, { user: h.user, uniqueKey: `habit:${h._id}` });
}

export function streakOf(days, today = todayIST()) {
  const set = new Set(days);
  let d = set.has(today) ? today : shiftDay(today, -1); // today not done yet does not break it
  let n = 0;
  while (set.has(d)) { n++; d = shiftDay(d, -1); }
  return n;
}

async function serializeHabits(user, habits) {
  const today = todayIST();
  const since = shiftDay(today, -59);
  const checks = await HabitCheck.find({ user: user._id, habit: { $in: habits.map((h) => h._id) }, date: { $gte: shiftDay(today, -400) } }, { habit: 1, date: 1 }).lean();
  return habits.map((h) => {
    const days = checks.filter((c) => String(c.habit) === String(h._id)).map((c) => c.date);
    return {
      id: String(h._id), name: h.name, emoji: h.emoji, remindAt: h.remindAt, archived: h.archived,
      doneToday: days.includes(today), streak: streakOf(days, today), last60: days.filter((d) => d >= since).sort(), total: days.length,
    };
  });
}

export async function listHabits(user) {
  return serializeHabits(user, await Habit.find({ user: user._id }).sort({ archived: 1, createdAt: 1 }));
}
export async function createHabit(user, { name, emoji, remindAt }) {
  if (await Habit.countDocuments({ user: user._id, archived: false }) >= 20) throw new HttpError(409, 'too_many', 'You can track up to 20 habits');
  const h = await Habit.create({ user: user._id, name, emoji: emoji || '✅', remindAt: remindAt || null });
  await bookHabit(h);
  return (await serializeHabits(user, [h]))[0];
}
export async function updateHabit(user, id, patch) {
  const h = await Habit.findOne({ _id: id, user: user._id });
  if (!h) throw new HttpError(404, 'habit_not_found', 'That habit does not exist');
  for (const k of ['name', 'emoji', 'archived']) if (patch[k] !== undefined) h[k] = patch[k];
  if (patch.remindAt !== undefined) h.remindAt = patch.remindAt || null;
  await h.save();
  await bookHabit(h);
  return (await serializeHabits(user, [h]))[0];
}
export async function deleteHabit(user, id) {
  const h = await Habit.findOneAndDelete({ _id: id, user: user._id });
  if (!h) throw new HttpError(404, 'habit_not_found', 'That habit does not exist');
  await HabitCheck.deleteMany({ habit: h._id });
  await cancelJobs({ uniqueKey: `habit:${h._id}` });
}
// Ticks (or unticks) a day: today or up to 7 days back.
export async function checkHabit(user, id, { date = todayIST(), done = true }) {
  const today = todayIST();
  if (date > today || date < shiftDay(today, -7)) throw new HttpError(400, 'bad_date', 'You can tick today or the last 7 days');
  const h = await Habit.findOne({ _id: id, user: user._id });
  if (!h) throw new HttpError(404, 'habit_not_found', 'That habit does not exist');
  if (done) await HabitCheck.updateOne({ habit: h._id, date }, { $setOnInsert: { user: user._id } }, { upsert: true });
  else await HabitCheck.deleteOne({ habit: h._id, date });
  return (await serializeHabits(user, [h]))[0];
}
// The timed job.
export async function runHabitReminder({ id }) {
  const h = await Habit.findById(id);
  if (!h || h.archived || !h.remindAt) return;
  if (!(await HabitCheck.exists({ habit: h._id, date: todayIST() }))) {
    await notify({ _id: h.user }, { kind: 'habit', title: `${h.emoji} ${clip(h.name, 100)}`, body: 'Done today? Tick it off.', url: '/life?tab=habits' });
  }
  await bookHabit(h);
}

// ---------------------------------------------------------------------------------------------
// Medicines (reminders only)

export function nextDose(m, now = new Date()) {
  if (m.paused || !m.times.length) return null;
  const times = [...m.times].sort();
  const start = m.startDate > todayIST(now) ? m.startDate : todayIST(now);
  for (let i = 0; i < 9; i++) {
    const day = shiftDay(start, i);
    if (m.endDate && day > m.endDate) return null;
    for (const time of times) {
      const when = at(day, time);
      if (when > new Date(now.getTime() + 30_000)) return { at: when, date: day, time };
    }
  }
  return null;
}

async function bookMedicine(m) {
  await cancelJobs({ uniqueKey: `med:${m._id}` });
  const next = nextDose(m);
  if (next) await scheduleJob('medicine-dose', next.at, { id: String(m._id), date: next.date, time: next.time }, { user: m.user, uniqueKey: `med:${m._id}` });
  return next;
}

const serializeMedicine = (m, next) => ({
  id: String(m._id), name: m.name, dose: m.dose, times: [...m.times].sort(), startDate: m.startDate, endDate: m.endDate, notes: m.notes, paused: m.paused,
  next: next ? { date: next.date, time: next.time } : null,
});

export async function listMedicines(user) {
  return (await Medicine.find({ user: user._id }).sort({ createdAt: 1 })).map((m) => serializeMedicine(m, nextDose(m)));
}
export async function addMedicine(user, body) {
  if (await Medicine.countDocuments({ user: user._id }) >= 30) throw new HttpError(409, 'too_many', 'You can add up to 30 medicines');
  const startDate = body.startDate ?? todayIST();
  if (body.endDate && body.endDate < startDate) throw new HttpError(400, 'bad_dates', 'The end date is before the start date');
  const m = await Medicine.create({ user: user._id, ...body, times: [...new Set(body.times)].sort(), startDate });
  return serializeMedicine(m, await bookMedicine(m));
}
export async function updateMedicine(user, id, patch) {
  const m = await Medicine.findOne({ _id: id, user: user._id });
  if (!m) throw new HttpError(404, 'medicine_not_found', 'That medicine does not exist');
  for (const k of ['name', 'dose', 'startDate', 'endDate', 'notes', 'paused']) if (patch[k] !== undefined) m[k] = patch[k];
  if (patch.times) m.times = [...new Set(patch.times)].sort();
  if (m.endDate && m.endDate < m.startDate) throw new HttpError(400, 'bad_dates', 'The end date is before the start date');
  await m.save();
  return serializeMedicine(m, await bookMedicine(m));
}
export async function deleteMedicine(user, id) {
  const m = await Medicine.findOneAndDelete({ _id: id, user: user._id });
  if (!m) throw new HttpError(404, 'medicine_not_found', 'That medicine does not exist');
  await MedicineLog.deleteMany({ medicine: m._id });
  await cancelJobs({ uniqueKey: `med:${m._id}` });
}

// A day's doses, each with whether it was marked taken.
export async function medicineDay(user, { date = todayIST() } = {}) {
  const meds = await Medicine.find({ user: user._id, paused: false, startDate: { $lte: date }, $or: [{ endDate: null }, { endDate: { $gte: date } }] }).lean();
  const logs = await MedicineLog.find({ user: user._id, date }).lean();
  const taken = new Set(logs.map((l) => `${l.medicine}:${l.time}`));
  return {
    date, note: MEDICINE_NOTE,
    doses: meds.flatMap((m) => m.times.map((time) => ({ medicineId: String(m._id), name: m.name, dose: m.dose, time, taken: taken.has(`${m._id}:${time}`) }))).sort((a, b) => a.time.localeCompare(b.time) || a.name.localeCompare(b.name)),
  };
}
export async function markTaken(user, id, { date, time, taken = true }) {
  const today = todayIST();
  if (date > today || date < shiftDay(today, -2)) throw new HttpError(400, 'bad_date', 'You can mark today or the last two days');
  const m = await Medicine.findOne({ _id: id, user: user._id }).lean();
  if (!m || !m.times.includes(time)) throw new HttpError(404, 'dose_not_found', 'That dose does not exist');
  if (taken) await MedicineLog.updateOne({ medicine: m._id, date, time }, { $setOnInsert: { user: user._id } }, { upsert: true });
  else await MedicineLog.deleteOne({ medicine: m._id, date, time });
  return medicineDay(user, { date });
}
// The timed job: the reminder, then the next one is booked.
export async function runMedicineDose({ id, date, time }) {
  const m = await Medicine.findById(id);
  if (!m) return;
  if (!m.paused && !(await MedicineLog.exists({ medicine: m._id, date, time }))) {
    await notify({ _id: m.user }, { kind: 'medicine', title: `💊 ${clip(m.name, 80)}${m.dose ? ` — ${clip(m.dose, 30)}` : ''}`, body: `${time} · Tap to mark it taken`, url: '/life?tab=medicines' });
  }
  await bookMedicine(m);
}

// ---------------------------------------------------------------------------------------------
// Trips

async function tripWeather(destination, startDate, days) {
  if (!startDate) return null;
  const ahead = (Date.parse(`${startDate}T00:00:00Z`) - Date.parse(`${todayIST()}T00:00:00Z`)) / DAY_MS;
  if (ahead < 0 || ahead > 14) return null; // forecasts only go about two weeks out
  try {
    const g = await (await fetcher(`https://geocoding-api.open-meteo.com/v1/search?${new URLSearchParams({ name: destination, count: '1', language: 'en', format: 'json' })}`, { signal: AbortSignal.timeout(10_000) })).json();
    const p = g?.results?.[0];
    if (!p) return null;
    const end = shiftDay(startDate, Math.min(days, 16 - ahead) - 1);
    const f = await (await fetcher(`https://api.open-meteo.com/v1/forecast?${new URLSearchParams({ latitude: p.latitude, longitude: p.longitude, timezone: 'auto', start_date: startDate, end_date: end, daily: 'temperature_2m_max,temperature_2m_min,precipitation_probability_max' })}`, { signal: AbortSignal.timeout(10_000) })).json();
    return { place: [p.name, p.admin1, p.country].filter(Boolean).join(', '), days: (f.daily?.time ?? []).map((d, i) => ({ date: d, max: f.daily.temperature_2m_max[i], min: f.daily.temperature_2m_min[i], rainChance: f.daily.precipitation_probability_max?.[i] ?? null })), source: { name: 'Open-Meteo', url: 'https://open-meteo.com/' } };
  } catch { return null; }
}

const serializeTrip = (t, spent = 0) => ({
  id: String(t._id), destination: t.destination, from: t.from, startDate: t.startDate, days: t.days, people: t.people, budget: t.budget, style: t.style, interests: t.interests,
  plan: t.plan, spent, createdAt: t.createdAt,
});

export async function planTrip(user, { destination, from = '', startDate = null, days, people, budget, style, interests = '', language }) {
  if (await Trip.countDocuments({ user: user._id }) >= 30) throw new HttpError(409, 'too_many', 'You can keep up to 30 trips. Delete one first.');
  const text = await ask(user, {
    fast: false, maxOutputTokens: 7000,
    system: 'You plan practical trips for travellers from India, with honest costs in Indian rupees. Reply with one JSON object only.',
    text: `Plan a ${days}-day trip to ${clip(destination, 80)}${from ? ` from ${clip(from, 80)}` : ''} for ${people} ${people === 1 ? 'person' : 'people'}, ${style} style, with a total budget of ₹${budget} for everyone${startDate ? `, starting ${startDate}` : ''}.${interests ? ` They like: ${clip(interests, 200)}.` : ''} Write in ${LANG[language]}.
{"title": "short trip title", "summary": "2 lines", "days": [{"day": 1, "title": "theme of the day", "items": [{"time": "Morning | Afternoon | Evening", "what": "what to do, where", "cost": estimated rupees for the whole group as a number}]}], "budget": {"travel": rupees, "stay": rupees, "food": rupees, "activities": rupees, "other": rupees}, "tips": ["local tips, safety, how to get around"], "packing": ["what to pack for this place and season"]}
Keep the budget total at or under ₹${budget}; if that is not realistic, keep it as low as possible and say so in "summary". Costs are estimates: do not name exact hotel prices or invent bookings.`,
  });
  const j = firstJson(text);
  if (!j?.days?.length) throw new HttpError(502, 'ai_unreadable', 'The AI did not return a usable plan. Try again.');
  const num = (v) => Math.max(0, Math.round(Number(v) || 0));
  const parts = Object.fromEntries(['travel', 'stay', 'food', 'activities', 'other'].map((k) => [k, num(j.budget?.[k])]));
  const planned = Object.values(parts).reduce((a, b) => a + b, 0);
  const plan = {
    title: clip(j.title, 120), summary: clip(j.summary, 600),
    days: j.days.slice(0, days).map((d, i) => ({ day: i + 1, title: clip(d.title, 120), items: (Array.isArray(d.items) ? d.items : []).slice(0, 8).map((it) => ({ time: clip(it.time, 30), what: clip(it.what, 300), cost: num(it.cost) })) })),
    budget: parts, planned, overBudget: planned > budget, difference: budget - planned,
    tips: (Array.isArray(j.tips) ? j.tips : []).slice(0, 10).map((x) => clip(x, 300)), packing: (Array.isArray(j.packing) ? j.packing : []).slice(0, 15).map((x) => clip(x, 100)),
    weather: await tripWeather(destination, startDate, days),
  };
  const t = await Trip.create({ user: user._id, destination, from, startDate, days, people, budget: budget * 100, style, interests, plan });
  return serializeTrip(t);
}

async function spentOn(tripIds) {
  const rows = await Expense.aggregate([{ $match: { trip: { $in: tripIds } } }, { $group: { _id: '$trip', amount: { $sum: '$amount' } } }]);
  return new Map(rows.map((r) => [String(r._id), r.amount]));
}
export async function listTrips(user) {
  const trips = await Trip.find({ user: user._id }).sort({ createdAt: -1 }).limit(30);
  const spent = await spentOn(trips.map((t) => t._id));
  return trips.map((t) => serializeTrip(t, spent.get(String(t._id)) ?? 0));
}
export async function getTrip(user, id) {
  const t = await Trip.findOne({ _id: id, user: user._id });
  if (!t) throw new HttpError(404, 'trip_not_found', 'That trip does not exist');
  return serializeTrip(t, (await spentOn([t._id])).get(String(t._id)) ?? 0);
}
export async function deleteTrip(user, id) {
  const t = await Trip.findOneAndDelete({ _id: id, user: user._id });
  if (!t) throw new HttpError(404, 'trip_not_found', 'That trip does not exist');
  await Expense.updateMany({ trip: t._id }, { $set: { trip: null } }); // the money spent stays in Money
}

// ---------------------------------------------------------------------------------------------
// Gifts

export async function giftIdeas(user, { forWhom, age = null, occasion, interests = '', min, max, language }) {
  const text = await ask(user, {
    system: 'You suggest thoughtful, practical gifts in India. Reply with one JSON object only.',
    text: `Suggest 8 gift ideas in ${LANG[language]} for: ${clip(forWhom, 80)}${age ? `, aged ${age}` : ''}. Occasion: ${clip(occasion, 80)}.${interests ? ` They like: ${clip(interests, 200)}.` : ''} Budget: ₹${min} to ₹${max}.
{"ideas": [{"name": "the gift", "why": "why it suits them, one line", "priceMin": rupees, "priceMax": rupees, "where": "the kind of shop or market to look in (no links, no shop names you are unsure of)", "diy": false}]}
Include 1-2 home-made or experience ideas (diy: true). Every price must be inside the budget.`,
  });
  const j = firstJson(text);
  const ideas = (Array.isArray(j?.ideas) ? j.ideas : []).map((i) => ({
    name: clip(i.name, 100), why: clip(i.why, 300), priceMin: Math.max(0, Math.round(Number(i.priceMin) || 0)), priceMax: Math.max(0, Math.round(Number(i.priceMax) || 0)),
    where: clip(i.where, 150), diy: Boolean(i.diy),
  })).filter((i) => i.name && i.priceMin <= max * 1.05).slice(0, 10);
  if (!ideas.length) throw new HttpError(502, 'ai_unreadable', 'No ideas came back. Try again.');
  return { ideas, note: 'Prices are rough guides; check before you buy.' };
}

export async function removeLifeData(userId) {
  const [habits, meds] = await Promise.all([Habit.find({ user: userId }, { _id: 1 }).lean(), Medicine.find({ user: userId }, { _id: 1 }).lean()]);
  for (const h of habits) await cancelJobs({ uniqueKey: `habit:${h._id}` });
  for (const m of meds) await cancelJobs({ uniqueKey: `med:${m._id}` });
  await Promise.all([Expense, Budget, Habit, HabitCheck, Trip, Medicine, MedicineLog].map((M) => M.deleteMany({ user: userId })));
}
