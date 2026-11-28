// Phase U: personal life tools — money by chat, budgets, habits, medicines, trips, gifts.
import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer } from './helpers.js';
import { backgroundKind, extrasResponse, fakeGemini, isEmbedCall, embeddingResponse, jsonResponse, replyEvents, sseResponse } from './fakeGemini.js';
import { __setGeminiFetch } from '../src/ai/gemini.js';
import { flushBackground } from '../src/services/background.js';
import { __setLifeFetch, readExpenses, runHabitReminder, runMedicineDose, todayIST } from '../src/services/life.service.js';
import { Budget, Expense, Habit, HabitCheck, Job, KnowledgeItem, Medicine, MedicineLog, Notification, Trip, Usage, User } from '../src/models/index.js';

let t;
let f;
before(async () => { t = await startTestServer(); });
after(() => t.stop());
afterEach(async () => { await flushBackground(); __setGeminiFetch(null, null); __setLifeFetch(null); });

let seq = 0;
const signUp = async (name = 'Asha') => {
  const r = (await t.api('POST', '/api/auth/register', { body: { name, email: `pu${++seq}@example.com`, password: 'correct horse 1' } })).body;
  return { ...r, id: (await User.findOne({ email: r.user.email }))._id };
};
const lastText = (c) => c.body.input?.at(-1)?.content?.find((x) => x.type === 'text')?.text ?? '';
function ai(reply) {
  f = fakeGemini((c) => {
    if (isEmbedCall(c)) return embeddingResponse(c);
    if (backgroundKind(c)) return extrasResponse();
    return sseResponse(replyEvents(reply(lastText(c), c)));
  });
  __setGeminiFetch(f.fn, async () => {});
  return f;
}
const messages = async (id) => (await Usage.findOne({ user: id }))?.messages ?? 0;
const DAY = 86_400_000;
const shift = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const chat = (me, text) => t.api('POST', '/api/life/money/chat', { token: me.token, body: { text } }).then((r) => r.body);

test('money by chat: rules read English, Bengali and Hindi with no AI; questions are answered from the numbers', async () => {
  const me = await signUp();
  ai(() => { throw new Error('the AI should not be asked'); });
  const a = await chat(me, 'lunch 200, auto 60 and tea 20');
  assert.equal(a.usedAi, false);
  assert.deepEqual(a.saved.map((e) => [e.amount, e.category, e.note]), [[20000, 'food', 'lunch'], [6000, 'travel', 'auto'], [2000, 'food', 'tea']]);
  assert.match(a.reply, /^Saved ₹200 lunch \(food\); ₹60 auto \(travel\); ₹20 tea \(food\)\.$/);
  const b = await chat(me, 'বাজার ৪৫০ টাকা গতকাল');
  assert.deepEqual(b.saved.map((e) => [e.amount, e.category, e.date]), [[45000, 'groceries', shift(todayIST(), -1)]]);
  assert.equal((await chat(me, 'Rs. 1,250.50 electricity bill')).saved[0].amount, 125050, 'Indian thousands commas are part of the amount');
  assert.equal((await chat(me, 'दूध 56 रुपये')).saved[0].category, 'groceries');
  assert.deepEqual(readExpenses('রিকশা ৪০ টাকা, रिक्शा 30').map((e) => e.category), ['travel', 'travel'], 'rickshaw in Bengali and Hindi is travel');

  const q = await chat(me, 'how much on food this month?');
  assert.equal(q.reply, 'This month, Food: ₹220 (2 entries).');
  assert.match((await chat(me, 'কত খরচ হল আজ?')).reply, /^Today: ₹1,586\.5 in all — Bills ₹1,250\.5, Food ₹220, Travel ₹60, Groceries ₹56\.$/);
  assert.equal(await messages(me.id), 0, 'no AI, no message used');
  assert.equal(f.calls.length, 0);
});

test('money by chat: the AI reads what the rules cannot (one message); it never invents an amount', async () => {
  const me = await signUp();
  const seen = [];
  ai((text) => {
    seen.push(text);
    if (text.includes('cousin')) return JSON.stringify({ kind: 'expense', items: [{ amount: 1500, category: 'gifts', note: 'birthday gift for cousin', date: '2099-01-01' }, { amount: -5 }] });
    return JSON.stringify({ kind: 'none' });
  });
  const r = await chat(me, 'got my cousin a birthday gift, fifteen hundred');
  assert.equal(r.usedAi, true);
  assert.deepEqual(r.saved.map((e) => [e.amount, e.category, e.date]), [[150000, 'gifts', todayIST()]], 'a future date becomes today; a negative amount is dropped');
  assert.match(seen[0], /Never invent an amount that is not written/);
  assert.equal(await messages(me.id), 1);
  assert.match((await chat(me, 'what a lovely day')).reply, /I could not find an amount/);
});

test('money: summary, budgets warn once at 80% and 100%, edits keep other fields, CSV is safe for spreadsheets', async () => {
  const me = await signUp();
  const today = todayIST();
  await t.api('PUT', '/api/life/money/budgets', { token: me.token, body: { category: 'food', amount: 1000 } });
  await t.api('POST', '/api/life/money/expenses', { token: me.token, body: { amount: 700, category: 'food', note: 'groceries run', date: today } });
  assert.equal(await Notification.countDocuments({ user: me.id, kind: 'money' }), 0);
  const e = (await t.api('POST', '/api/life/money/expenses', { token: me.token, body: { amount: 150, category: 'food', note: '=HYPERLINK("x")', date: today } })).body.expense;
  assert.equal((await Notification.findOne({ user: me.id, kind: 'money' })).title, '💸 80% of your food budget used');
  await t.api('POST', '/api/life/money/expenses', { token: me.token, body: { amount: 10, category: 'food', date: today } });
  assert.equal(await Notification.countDocuments({ user: me.id, kind: 'money' }), 1, 'not twice');
  await t.api('POST', '/api/life/money/expenses', { token: me.token, body: { amount: 200, category: 'food', date: today } });
  assert.equal((await Notification.findOne({ user: me.id, kind: 'money' }).sort({ createdAt: -1 })).title, '💸 Over your food budget');

  const edited = (await t.api('PATCH', `/api/life/money/expenses/${e.id}`, { token: me.token, body: { amount: 160 } })).body.expense;
  assert.deepEqual([edited.amount, edited.category, edited.note], [16000, 'food', '=HYPERLINK("x")'], 'a PATCH keeps what was not sent');
  const month = today.slice(0, 7);
  const s = (await t.api('GET', `/api/life/money/summary?month=${month}`, { token: me.token })).body;
  assert.equal(s.total, 107000);
  assert.deepEqual(s.byCategory.map((c) => [c.category, c.amount]), [['food', 107000]]);
  assert.deepEqual(s.budgets, [{ category: 'food', amount: 100000, spent: 107000 }]);
  const csv = await fetch(`${t.base}/api/life/money/export?month=${month}`, { headers: { authorization: `Bearer ${me.token}` } });
  assert.match(csv.headers.get('content-disposition'), /lumen-expenses-\d{4}-\d{2}\.csv/);
  const text = await csv.text();
  assert.ok(text.includes(`,food,160.00,"'=HYPERLINK(""x"")"`), 'a formula is defused');
  assert.equal((await t.api('POST', '/api/life/money/expenses', { token: me.token, body: { amount: 5, date: shift(today, 2) } })).body.error.code, 'future_date');
  const other = await signUp('Ravi');
  assert.equal((await t.api('DELETE', `/api/life/money/expenses/${e.id}`, { token: other.token })).status, 404);
});

test('habits: check-ins and streaks; a daily reminder only when not done; archiving keeps the reminder time', async () => {
  const me = await signUp();
  const today = todayIST();
  const h = (await t.api('POST', '/api/life/habits', { token: me.token, body: { name: 'Read 20 pages', emoji: '📖', remindAt: '21:00' } })).body.habit;
  const job = await Job.findOne({ uniqueKey: `habit:${h.id}`, status: 'pending' });
  assert.equal(job.kind, 'habit-reminder');
  assert.equal(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' }).format(job.runAt), '21:00');

  await t.api('POST', `/api/life/habits/${h.id}/check`, { token: me.token, body: { date: shift(today, -1) } });
  assert.equal((await t.api('GET', '/api/life/habits', { token: me.token })).body.habits[0].streak, 1, 'yesterday counts while today is still open');
  const done = (await t.api('POST', `/api/life/habits/${h.id}/check`, { token: me.token, body: {} })).body.habit;
  assert.deepEqual([done.doneToday, done.streak, done.total], [true, 2, 2]);
  assert.equal((await t.api('POST', `/api/life/habits/${h.id}/check`, { token: me.token, body: { date: shift(today, -9) } })).body.error.code, 'bad_date');

  await runHabitReminder({ id: h.id });
  assert.equal(await Notification.countDocuments({ user: me.id, kind: 'habit' }), 0, 'already done today');
  await t.api('POST', `/api/life/habits/${h.id}/check`, { token: me.token, body: { done: false } });
  await runHabitReminder({ id: h.id });
  assert.equal((await Notification.findOne({ user: me.id, kind: 'habit' })).title, '📖 Read 20 pages');

  const archived = (await t.api('PATCH', `/api/life/habits/${h.id}`, { token: me.token, body: { archived: true } })).body.habit;
  assert.equal(archived.remindAt, '21:00', 'a PATCH keeps what was not sent');
  assert.equal(await Job.countDocuments({ uniqueKey: `habit:${h.id}`, status: 'pending' }), 0, 'archived: no reminders');
  assert.equal((await t.api('DELETE', `/api/life/habits/${h.id}`, { token: me.token })).status, 204);
  assert.equal(await HabitCheck.countDocuments({ habit: h.id }), 0);
});

test('medicines: reminders at the times entered, a taken log, never any AI or dose advice', async () => {
  const me = await signUp();
  ai(() => { throw new Error('the AI must never be asked about medicines'); });
  const today = todayIST();
  const m = (await t.api('POST', '/api/life/medicines', { token: me.token, body: { name: 'Metformin 500', dose: '1 tablet after food', times: ['20:00', '08:00'], endDate: shift(today, 5) } })).body.medicine;
  assert.deepEqual(m.times, ['08:00', '20:00']);
  assert.ok(m.next);
  const job = await Job.findOne({ uniqueKey: `med:${m.id}`, status: 'pending' });
  assert.equal(job.kind, 'medicine-dose');
  assert.deepEqual([job.payload.date, job.payload.time], [m.next.date, m.next.time]);

  const list = (await t.api('GET', '/api/life/medicines', { token: me.token })).body;
  assert.match(list.note, /does not give medical advice/);
  const dayView = (await t.api('GET', '/api/life/medicines/day', { token: me.token })).body;
  assert.deepEqual(dayView.doses.map((d) => [d.time, d.taken]), [['08:00', false], ['20:00', false]]);
  const marked = (await t.api('POST', `/api/life/medicines/${m.id}/taken`, { token: me.token, body: { date: today, time: '08:00' } })).body;
  assert.deepEqual(marked.doses.map((d) => d.taken), [true, false]);
  assert.equal((await t.api('POST', `/api/life/medicines/${m.id}/taken`, { token: me.token, body: { date: today, time: '13:00' } })).body.error.code, 'dose_not_found');

  // The timed job: no reminder for a dose already taken; a reminder for one not taken; the next is booked.
  await runMedicineDose({ id: m.id, date: today, time: '08:00' });
  assert.equal(await Notification.countDocuments({ user: me.id, kind: 'medicine' }), 0);
  await runMedicineDose({ id: m.id, date: today, time: '20:00' });
  const n = await Notification.findOne({ user: me.id, kind: 'medicine' });
  assert.equal(n.title, '💊 Metformin 500 — 1 tablet after food');
  assert.equal(n.body, '20:00 · Tap to mark it taken');
  assert.equal(await Job.countDocuments({ uniqueKey: `med:${m.id}`, status: 'pending' }), 1);

  const paused = (await t.api('PATCH', `/api/life/medicines/${m.id}`, { token: me.token, body: { paused: true } })).body.medicine;
  assert.deepEqual([paused.dose, paused.endDate, paused.next], ['1 tablet after food', shift(today, 5), null], 'a PATCH keeps what was not sent');
  assert.equal(await Job.countDocuments({ uniqueKey: `med:${m.id}`, status: 'pending' }), 0);
  assert.equal(f.calls.length, 0, 'no AI at all');
  assert.equal((await t.api('POST', '/api/life/medicines', { token: me.token, body: { name: 'X', times: ['08:00'], startDate: today, endDate: shift(today, -1) } })).body.error.code, 'bad_dates');
});

test('trips: the server adds up the AI budget against yours, real weather when soon, money spent on the trip', async () => {
  const me = await signUp();
  const start = shift(todayIST(), 3);
  const seen = {};
  ai((text) => {
    seen.text = text;
    return JSON.stringify({ title: 'Hills on a budget', summary: 'Tight but doable.', days: [{ day: 1, title: 'Arrive', items: [{ time: 'Morning', what: 'Toy train', cost: 1000 }] }, { day: 2, title: 'Tiger Hill', items: [] }, { day: 3, title: 'Back', items: [] }, { day: 4, title: 'extra day dropped', items: [] }],
      budget: { travel: 5000, stay: 6000, food: 2500, activities: 1000, other: 'x' }, tips: ['Carry warm clothes'], packing: ['Jacket'] });
  });
  const urls = [];
  __setLifeFetch(async (url) => {
    urls.push(url);
    if (url.includes('geocoding')) return jsonResponse(200, { results: [{ name: 'Darjeeling', admin1: 'West Bengal', country: 'India', latitude: 27.04, longitude: 88.26 }] });
    return jsonResponse(200, { daily: { time: [start], temperature_2m_max: [12], temperature_2m_min: [4], precipitation_probability_max: [10] } });
  });
  const r = await t.api('POST', '/api/life/trips', { token: me.token, body: { destination: 'Darjeeling', from: 'Kolkata', startDate: start, days: 3, people: 2, budget: 12000, style: 'budget' } });
  assert.equal(r.status, 201);
  assert.match(seen.text, /3-day trip to Darjeeling from Kolkata for 2 people, budget style, with a total budget of ₹12000/);
  const p = r.body.trip.plan;
  assert.equal(p.days.length, 3);
  assert.equal(p.planned, 14500);
  assert.deepEqual([p.overBudget, p.difference], [true, -2500], 'the server checks the sum, not the AI');
  assert.equal(p.weather.days[0].min, 4);
  assert.ok(urls[1].includes(`start_date=${start}`));
  await t.api('POST', '/api/life/money/expenses', { token: me.token, body: { amount: 450, category: 'travel', note: 'shared jeep', date: todayIST(), tripId: r.body.trip.id } });
  assert.equal((await t.api('GET', `/api/life/trips/${r.body.trip.id}`, { token: me.token })).body.trip.spent, 45000);
  assert.equal((await t.api('DELETE', `/api/life/trips/${r.body.trip.id}`, { token: me.token })).status, 204);
  assert.equal(await Expense.countDocuments({ user: me.id }), 1, 'the money spent stays in Money');
});

test('gifts: ideas inside the budget only', async () => {
  const me = await signUp();
  ai(() => JSON.stringify({ ideas: [{ name: 'Fountain pen', why: 'She writes letters', priceMin: 800, priceMax: 1200, where: 'stationery shop' }, { name: 'Gold chain', priceMin: 50000, priceMax: 90000 }, { name: 'Hand-made card', priceMin: 0, priceMax: 100, diy: true }] }));
  const r = (await t.api('POST', '/api/life/gifts', { token: me.token, body: { forWhom: 'my grandmother', age: 75, occasion: 'birthday', min: 500, max: 1500, language: 'bn' } })).body;
  assert.deepEqual(r.ideas.map((i) => [i.name, i.diy]), [['Fountain pen', false], ['Hand-made card', true]]);
  assert.match(lastText(f.calls.at(-1)), /in Bengali \(বাংলা\) for: my grandmother, aged 75/);
  assert.equal((await t.api('POST', '/api/life/gifts', { token: me.token, body: { forWhom: 'x y', occasion: 'party', min: 2000, max: 1000 } })).status, 400);
});

test('knowledge base: switching "use in answers" keeps the tags (a PATCH used to reset them)', async () => {
  const me = await signUp();
  const item = await KnowledgeItem.create({ user: me.id, kind: 'note', title: 'Wifi', text: 'Router is in the hall', tags: ['home', 'tech'] });
  const r = await t.api('PATCH', `/api/brain/knowledge/${item._id}`, { token: me.token, body: { useInAnswers: false } });
  assert.equal(r.status, 200);
  assert.deepEqual((await KnowledgeItem.findById(item._id)).tags, ['home', 'tech']);
});

test('deleting the account removes money, budgets, habits, trips and medicines (and their reminders)', async () => {
  const me = await signUp();
  await t.api('POST', '/api/life/money/expenses', { token: me.token, body: { amount: 10, date: todayIST() } });
  await t.api('PUT', '/api/life/money/budgets', { token: me.token, body: { category: 'total', amount: 5000 } });
  const h = (await t.api('POST', '/api/life/habits', { token: me.token, body: { name: 'Walk', remindAt: '07:00' } })).body.habit;
  await t.api('POST', `/api/life/habits/${h.id}/check`, { token: me.token, body: {} });
  const m = (await t.api('POST', '/api/life/medicines', { token: me.token, body: { name: 'Vitamin D', times: ['09:00'] } })).body.medicine;
  await Trip.create({ user: me.id, destination: 'Puri', days: 2, budget: 500000 });
  assert.equal((await t.api('DELETE', '/api/me', { token: me.token, body: { password: 'correct horse 1', mode: 'now' } })).status, 200);
  for (const M of [Expense, Budget, Habit, HabitCheck, Trip, Medicine, MedicineLog]) assert.equal(await M.countDocuments({ user: me.id }), 0, M.modelName);
  assert.equal(await Job.countDocuments({ uniqueKey: { $in: [`habit:${h.id}`, `med:${m.id}`] }, status: 'pending' }), 0);
});
