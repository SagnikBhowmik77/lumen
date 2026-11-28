// Phase X: website widgets, the Pro plan through Razorpay (test mode), the school plan (classes,
// usage reports), creator personas (gallery, copies, stats, featuring).
import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { startTestServer } from './helpers.js';
import { backgroundKind, extrasResponse, fakeGemini, isEmbedCall, embeddingResponse, replyEvents, sseResponse } from './fakeGemini.js';
import { __setGeminiFetch } from '../src/ai/gemini.js';
import { flushBackground } from '../src/services/background.js';
import { config } from '../src/config.js';
import { __setBillingFetch } from '../src/services/business.service.js';
import { stripCitations } from '../src/services/widget.service.js';
import { limitFor } from '../src/services/usage.service.js';
import { ClassGroup, Conversation, Institution, Notification, Payment, Usage, User, Widget, WidgetDay } from '../src/models/index.js';

let t;
const savedBilling = { ...config.billing };
before(async () => { t = await startTestServer(); });
after(() => t.stop());
afterEach(async () => { await flushBackground(); __setGeminiFetch(null, null); __setBillingFetch(null); Object.assign(config.billing, savedBilling); });

let seq = 0;
const PASSWORD = 'correct horse 1';
const signUp = async (name = 'Asha Das') => {
  const r = (await t.api('POST', '/api/auth/register', { body: { name, email: `px${++seq}@example.com`, password: PASSWORD } })).body;
  return { ...r, id: String((await User.findOne({ email: r.user.email }))._id) };
};
const fresh = (who) => User.findById(who.id);
function ai(reply = () => 'Sure.') {
  const f = fakeGemini((c) => {
    if (isEmbedCall(c)) return embeddingResponse(c);
    if (backgroundKind(c)) return extrasResponse();
    return sseResponse(replyEvents(reply(c.body.system_instruction ?? '')));
  });
  __setGeminiFetch(f.fn, async () => {});
  return f;
}
const chatCalls = (f) => f.calls.filter((c) => !backgroundKind(c) && !isEmbedCall(c));
const messages = async (id) => (await Usage.findOne({ user: id }))?.messages ?? 0;
const SHOP = 'https://shop.example';
const visitor = (method, path, body, origin = SHOP) => t.api(method, path, { body, headers: origin ? { origin } : {} });

test('widget: made from a persona, only for its own websites, strict filter, counts against the owner, daily cap, new key', async () => {
  const me = await signUp('Mita Shop');
  const f = ai(() => 'We deliver across Kolkata in 2 days.');
  const persona = (await t.api('POST', '/api/personas', { token: me.token, body: { name: 'Shop helper', emoji: '🛍️', instructions: 'You help customers of Mita Sarees. Be warm and brief.' } })).body.persona;
  const bad = await t.api('POST', '/api/widgets', { token: me.token, body: { name: 'Help', origins: ['not a url'] } });
  assert.equal(bad.body.error.code, 'bad_origin');
  const r = await t.api('POST', '/api/widgets', { token: me.token, body: { name: 'Mita Sarees help', personaId: persona.id, origins: [`${SHOP}/about`, SHOP], greeting: 'Namaskar! Ask about sarees.', color: '#e11d48' } });
  assert.equal(r.status, 201);
  const w = r.body.widget;
  assert.deepEqual(w.origins, [SHOP], 'paths dropped, duplicates merged');
  assert.match(w.key, /^wk_/);
  assert.equal(w.snippet, `<script src="${config.apiUrl}/widget.js" data-key="${w.key}" async></script>`);
  assert.equal((await t.api('POST', '/api/widgets', { token: me.token, body: { name: 'Two', origins: [SHOP] } })).body.error.code, 'too_many', 'the free plan has one');

  const pre = await t.api('OPTIONS', `/api/widget/${w.key}/chat`, { headers: { origin: SHOP, 'access-control-request-method': 'POST' } });
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get('access-control-allow-origin'), SHOP);
  const cfg = await visitor('GET', `/api/widget/${w.key}/config`);
  assert.deepEqual(cfg.body, { name: 'Mita Sarees help', greeting: 'Namaskar! Ask about sarees.', color: '#e11d48', emoji: '🛍️' });
  assert.equal((await visitor('GET', `/api/widget/${w.key}/config`, undefined, 'https://evil.example')).body.error.code, 'origin_not_allowed');
  assert.equal((await visitor('GET', `/api/widget/${w.key}/config`, undefined, null)).body.error.code, 'origin_not_allowed');

  const chat = await visitor('POST', `/api/widget/${w.key}/chat`, { messages: [{ role: 'user', text: 'Do you deliver to Howrah?' }] });
  assert.equal(chat.status, 200);
  assert.equal(chat.body.reply, 'We deliver across Kolkata in 2 days.');
  const sys = chatCalls(f).at(-1).body.system_instruction;
  assert.match(sys, /You help customers of Mita Sarees/);
  assert.match(sys, /chat assistant on a website/);
  assert.match(sys, /CONTENT FILTER: STRICT/);
  assert.equal(await messages(me.id), 1, 'a visitor message uses one of the owner\'s messages');
  assert.equal((await WidgetDay.findOne({ widget: w.id })).messages, 1);

  await t.api('PATCH', `/api/widgets/${w.id}`, { token: me.token, body: { dailyCap: 2 } });
  assert.equal((await visitor('POST', `/api/widget/${w.key}/chat`, { messages: [{ role: 'user', text: 'Prices?' }] })).status, 200);
  const capped = await visitor('POST', `/api/widget/${w.key}/chat`, { messages: [{ role: 'user', text: 'More?' }] });
  assert.equal(capped.body.error.code, 'widget_busy');
  assert.equal(await messages(me.id), 2, 'a refused message is not counted');
  const list = (await t.api('GET', '/api/widgets', { token: me.token })).body.widgets;
  assert.equal(list[0].today, 2);
  assert.equal(list[0].days.length, 14);
  assert.equal(list[0].greeting, 'Namaskar! Ask about sarees.', 'a PATCH keeps what it did not send');

  // Seen live: the model cited the owner's file name in brackets; visitors never see it.
  assert.equal(stripCitations('কলকাতা এবং হাওড়ার মধ্যে ৩ কার্যদিবসে ডেলিভারি করা হয় (mita-sarees-policy.txt, part 1)।'), 'কলকাতা এবং হাওড়ার মধ্যে ৩ কার্যদিবসে ডেলিভারি করা হয়।');
  assert.equal(stripCitations('Free above ₹1500 [menu.pdf p. 2]. Call us (9 am to 5 pm).'), 'Free above ₹1500. Call us (9 am to 5 pm).');
  assert.ok(!('sources' in chat.body), 'document names are not sent to visitors');

  const js = await fetch(`${t.base}/widget.js`);
  assert.equal(js.headers.get('cross-origin-resource-policy'), 'cross-origin');
  assert.match(js.headers.get('content-type'), /javascript/);
  assert.match(await js.text(), /attachShadow/);

  const rotated = (await t.api('POST', `/api/widgets/${w.id}/key`, { token: me.token })).body.widget;
  assert.notEqual(rotated.key, w.key);
  assert.equal((await visitor('GET', `/api/widget/${w.key}/config`)).status, 404, 'the old snippet stops working');
});

function razorpayFake(seen) {
  let n = 0;
  return async (url, init) => {
    seen.push({ url: String(url), auth: init.headers.authorization, body: JSON.parse(init.body) });
    return new Response(JSON.stringify({ id: `order_TEST${++n}${Date.now()}`, amount: JSON.parse(init.body).amount, currency: 'INR', status: 'created' }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
}
const sign = (secret, text) => crypto.createHmac('sha256', secret).update(text).digest('hex');

test('Pro plan: off without keys, live keys refused, a test order, signature-checked payment, more messages, webhook renewal', async () => {
  const me = await signUp('Ravi Pro');
  Object.assign(config.billing, { keyId: '', keySecret: '', webhookSecret: '' });
  let st = (await t.api('GET', '/api/billing', { token: me.token })).body;
  assert.equal(st.configured, false);
  assert.equal(st.plans.pro.amount, 9900);
  assert.equal((await t.api('POST', '/api/billing/orders', { token: me.token, body: { plan: 'pro' } })).body.error.code, 'billing_not_configured');
  Object.assign(config.billing, { keyId: 'rzp_live_abc', keySecret: 'livesecret' });
  st = (await t.api('GET', '/api/billing', { token: me.token })).body;
  assert.equal(st.blockedLive, true);
  assert.equal(st.configured, false, 'live keys need RAZORPAY_ALLOW_LIVE');

  const seen = [];
  __setBillingFetch(razorpayFake(seen));
  Object.assign(config.billing, { keyId: 'rzp_test_abc', keySecret: 'testsecret', webhookSecret: 'whsecret' });
  const order = (await t.api('POST', '/api/billing/orders', { token: me.token, body: { plan: 'pro' } })).body.order;
  assert.equal(order.amount, 9900);
  assert.equal(order.keyId, 'rzp_test_abc');
  assert.equal(order.testMode, true);
  assert.equal(seen[0].url, 'https://api.razorpay.com/v1/orders');
  assert.equal(seen[0].auth, `Basic ${Buffer.from('rzp_test_abc:testsecret').toString('base64')}`);
  assert.equal(seen[0].body.currency, 'INR');

  assert.equal((await t.api('POST', '/api/billing/verify', { token: me.token, body: { orderId: order.orderId, paymentId: 'pay_X1', signature: 'forged' } })).body.error.code, 'bad_signature');
  assert.equal(limitFor(await fresh(me)), config.dailyMessageLimit);
  const ok = await t.api('POST', '/api/billing/verify', { token: me.token, body: { orderId: order.orderId, paymentId: 'pay_X1', signature: sign('testsecret', `${order.orderId}|pay_X1`) } });
  assert.equal(ok.body.current.tier, 'pro');
  const until1 = new Date(ok.body.current.until).getTime();
  assert.ok(Math.abs(until1 - (Date.now() + 30 * 86_400_000)) < 60_000);
  assert.equal(limitFor(await fresh(me)), config.proDailyLimit);
  assert.ok(await Notification.exists({ user: me.id, title: '⭐ Lumen Pro is on', body: /test payment/ }));
  await t.api('POST', '/api/billing/verify', { token: me.token, body: { orderId: order.orderId, paymentId: 'pay_X1', signature: sign('testsecret', `${order.orderId}|pay_X1`) } });
  assert.equal(new Date((await fresh(me)).plan.until).getTime(), until1, 'verifying twice does not add days');

  // Renewal through the webhook (signed over the raw body).
  const order2 = (await t.api('POST', '/api/billing/orders', { token: me.token, body: { plan: 'pro' } })).body.order;
  const event = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_X2', order_id: order2.orderId } } } });
  const hook = (sig) => fetch(`${t.base}/api/billing/webhook`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-razorpay-signature': sig }, body: event });
  assert.equal((await hook('nope')).status, 400);
  assert.equal((await hook(sign('whsecret', event))).status, 200);
  const until2 = new Date((await fresh(me)).plan.until).getTime();
  assert.ok(Math.abs(until2 - until1 - 30 * 86_400_000) < 5000, 'a renewal adds 30 days to the current end');
  const pays = (await t.api('GET', '/api/billing', { token: me.token })).body.payments;
  assert.deepEqual(pays.map((p) => [p.status, p.paymentId]), [['paid', 'pay_X2'], ['paid', 'pay_X1']]);
  assert.equal((await t.api('POST', '/api/widgets', { token: me.token, body: { name: 'One', origins: [SHOP] } })).status, 201);
  assert.equal((await t.api('POST', '/api/widgets', { token: me.token, body: { name: 'Two', origins: [SHOP] } })).status, 201, 'Pro allows more widgets');
});

test('school plan: institution, teachers, a class with its room, students join by code, usage report (counts only), paid plan for students', async () => {
  const head = await signUp('Principal Ghosh');
  const teacher2 = await signUp('Mr Sen');
  const student = await signUp('Riya Pal');
  const other = await signUp('Joy Roy');
  ai(() => 'Photosynthesis makes food from light.');
  const inst = (await t.api('POST', '/api/school/institutions', { token: head.token, body: { name: 'Kolkata Model School', kind: 'school' } })).body.institution;
  assert.equal(inst.teacherCode.length, 8);
  const joined = (await t.api('POST', '/api/school/institutions/join', { token: teacher2.token, body: { code: inst.teacherCode.toLowerCase() } })).body.institution;
  assert.deepEqual(joined.teachers.map((x) => x.name).sort(), ['Mr Sen', 'Principal Ghosh']);
  assert.equal(joined.teacherCode, undefined, 'only the owner sees the teacher code');

  const cls = (await t.api('POST', '/api/school/classes', { token: head.token, body: { name: 'Class 9 B', subject: 'Biology', institutionId: inst.id } })).body.class;
  assert.equal(cls.code.length, 6);
  assert.ok(cls.chatId);
  assert.equal((await t.api('POST', '/api/school/join', { token: student.token, body: { code: 'WRONG1' } })).body.error.code, 'code_invalid');
  const mine = (await t.api('POST', '/api/school/join', { token: student.token, body: { code: cls.code } })).body.class;
  assert.equal(mine.name, 'Class 9 B');
  assert.equal(mine.code, undefined, 'students do not see the code');
  const room = await Conversation.findById(cls.chatId).lean();
  assert.ok(room.room.enabled);
  assert.ok(room.room.members.some((m) => String(m.user) === student.id), 'the student is in the class room');
  assert.ok(await Notification.exists({ user: head.id, title: '🎒 Riya Pal joined Class 9 B' }));
  assert.equal((await t.api('GET', '/api/school/my-classes', { token: student.token })).body.classes[0].teacher, 'Principal Ghosh');

  const c2 = (await t.api('POST', '/api/chats', { token: student.token, body: {} })).body.chat;
  await t.api('POST', `/api/chats/${c2.id}/messages`, { token: student.token, body: { content: 'What is photosynthesis?' } });
  const detail = (await t.api('GET', `/api/school/classes/${cls.id}`, { token: head.token })).body.class;
  assert.deepEqual(detail.studentsList.map((s) => [s.name, s.today, s.week, s.activeDays]), [['Riya Pal', 1, 1, 1]]);
  assert.ok(!JSON.stringify(detail).includes('photosynthesis'), 'teachers see counts, never chats');
  assert.equal((await t.api('GET', `/api/school/classes/${cls.id}`, { token: other.token })).body.error.code, 'not_your_class');
  const csv = await fetch(`${t.base}/api/school/classes/${cls.id}/report.csv?days=7`, { headers: { authorization: `Bearer ${head.token}` } });
  assert.match(csv.headers.get('content-type'), /text\/csv/);
  const bytes = Buffer.from(await csv.arrayBuffer());
  assert.deepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf], 'a BOM, so Excel reads Bengali names right');
  const text = bytes.subarray(3).toString('utf8');
  assert.match(text.split('\r\n')[0], /^Student,\d{4}-\d{2}-\d{2},/);
  assert.match(text.split('\r\n')[1], /^Riya Pal,(0,){6}1,1$/);
  const report = (await t.api('GET', `/api/school/institutions/${inst.id}/report`, { token: head.token })).body.report;
  assert.deepEqual([report.students, report.messagesWeek, report.activeToday], [1, 1, 1]);
  assert.equal((await t.api('GET', `/api/school/institutions/${inst.id}/report`, { token: teacher2.token })).body.error.code, 'institution_not_found');

  // The school plan, bought by the institution's owner, raises every student's limit.
  __setBillingFetch(razorpayFake([]));
  Object.assign(config.billing, { keyId: 'rzp_test_abc', keySecret: 'testsecret' });
  const order = (await t.api('POST', '/api/billing/orders', { token: head.token, body: { plan: 'school', institutionId: inst.id, seats: 40 } })).body.order;
  assert.equal(order.amount, 40 * 2900);
  assert.equal((await t.api('POST', '/api/billing/orders', { token: teacher2.token, body: { plan: 'school', institutionId: inst.id, seats: 40 } })).body.error.code, 'institution_not_found');
  await t.api('POST', '/api/billing/verify', { token: head.token, body: { orderId: order.orderId, paymentId: 'pay_S1', signature: sign('testsecret', `${order.orderId}|pay_S1`) } });
  assert.equal((await fresh(student)).plan.tier, 'school');
  assert.equal(limitFor(await fresh(student)), config.proDailyLimit);
  await t.api('POST', `/api/school/classes/${cls.id}/leave`, { token: student.token });
  assert.equal(limitFor(await fresh(student)), config.dailyMessageLimit, 'leaving ends the school plan');
  assert.ok(!(await Conversation.findById(cls.chatId).lean()).room.members.some((m) => String(m.user) === student.id));
  await t.api('POST', '/api/school/join', { token: student.token, body: { code: cls.code } });
  assert.equal((await fresh(student)).plan.tier, 'school', 'joining a class of a paid institution gives the plan');
  const removed = (await t.api('DELETE', `/api/school/classes/${cls.id}/students/${student.id}`, { token: head.token })).body.class;
  assert.equal(removed.studentsList.length, 0);
});

test('creator personas: publish with a description, gallery, add a copy, stats, featured by an admin', async () => {
  const maker = await signUp('Tanya Creator');
  const fan = await signUp('Arjun Fan');
  const admin = await signUp('Site Admin');
  await User.updateOne({ _id: admin.id }, { $set: { role: 'admin' } });
  ai(() => 'Here is a calm study plan.');
  const p = (await t.api('POST', '/api/personas', { token: maker.token, body: { name: 'Board Exam Coach', emoji: '🎯', instructions: 'Coach CBSE students calmly.', category: 'study' } })).body.persona;
  assert.equal((await t.api('POST', `/api/creators/personas/${p.id}/publish`, { token: maker.token, body: { published: true } })).body.error.code, 'needs_description');
  await t.api('PATCH', `/api/personas/${p.id}`, { token: maker.token, body: { description: 'A calm coach for CBSE board exams' } });
  assert.equal((await t.api('POST', `/api/creators/personas/${p.id}/publish`, { token: maker.token, body: { published: true } })).body.persona.published, true);
  const other = (await t.api('POST', '/api/personas', { token: fan.token, body: { name: 'Joke Bot', description: 'Tells clean jokes all day long', instructions: 'Jokes.' } })).body.persona;
  await t.api('POST', `/api/creators/personas/${other.id}/publish`, { token: fan.token, body: { published: true } });

  let g = (await t.api('GET', '/api/creators/gallery?sort=new', { token: fan.token })).body.personas;
  assert.deepEqual(g.map((x) => x.name), ['Joke Bot', 'Board Exam Coach']);
  assert.equal(g[1].creator, 'Tanya C.');
  assert.ok(!('instructions' in g[1]), 'the gallery does not show the prompt');
  assert.equal((await t.api('GET', '/api/creators/gallery?category=study', { token: fan.token })).body.personas.length, 1);

  const copy = (await t.api('POST', `/api/creators/personas/${p.id}/copy`, { token: fan.token })).body.persona;
  assert.equal(copy.name, 'Board Exam Coach');
  assert.equal((await t.api('POST', `/api/creators/personas/${p.id}/copy`, { token: fan.token })).body.error.code, 'already_added');
  assert.equal((await t.api('POST', `/api/creators/personas/${p.id}/copy`, { token: maker.token })).body.error.code, 'own_persona');
  assert.equal((await t.api('POST', `/api/creators/personas/${copy.id}/publish`, { token: fan.token, body: { published: true } })).body.error.code, 'is_a_copy');
  const chat = (await t.api('POST', '/api/chats', { token: fan.token, body: { personaId: copy.id } })).body.chat;
  await t.api('POST', `/api/chats/${chat.id}/messages`, { token: fan.token, body: { content: 'Help me plan revision' } });

  const stats = (await t.api('GET', '/api/creators/me', { token: maker.token })).body.personas;
  assert.equal(stats[0].copies, 1);
  assert.equal(stats[0].chats, 1);
  assert.equal(stats[0].replies30, 1);
  assert.equal(stats[0].days.at(-1).replies, 1);

  assert.equal((await t.api('PATCH', `/api/creators/admin/personas/${other.id}`, { token: fan.token, body: { featured: true } })).status, 403);
  await t.api('PATCH', `/api/creators/admin/personas/${p.id}`, { token: admin.token, body: { featured: true } });
  g = (await t.api('GET', '/api/creators/gallery', { token: fan.token })).body.personas;
  assert.equal(g[0].name, 'Board Exam Coach');
  assert.equal(g[0].featured, true);
  assert.equal(g[0].copies, 1);
  await t.api('PATCH', `/api/creators/admin/personas/${p.id}`, { token: admin.token, body: { published: false } });
  assert.deepEqual((await t.api('GET', '/api/creators/gallery', { token: fan.token })).body.personas.map((x) => x.name), ['Joke Bot']);
});

test('kids mode blocks widgets and payments; deleting the account removes widgets, institutions, classes and payments', async () => {
  const me = await signUp('Mita Owner');
  const kid = await signUp('Tutun Kid');
  await t.api('POST', '/api/special/kids', { token: kid.token, body: { pin: '2468' } });
  assert.equal((await t.api('GET', '/api/widgets', { token: kid.token })).body.error.code, 'kids_mode');
  assert.equal((await t.api('GET', '/api/billing', { token: kid.token })).body.error.code, 'kids_mode');

  await t.api('POST', '/api/widgets', { token: me.token, body: { name: 'W', origins: [SHOP] } });
  const inst = (await t.api('POST', '/api/school/institutions', { token: me.token, body: { name: 'Test School' } })).body.institution;
  const cls = (await t.api('POST', '/api/school/classes', { token: me.token, body: { name: 'Class 5', institutionId: inst.id } })).body.class;
  await t.api('POST', '/api/school/join', { token: kid.token, body: { code: cls.code } });
  await Payment.create({ user: me.id, plan: 'pro', orderId: 'order_DEL1', amount: 9900 });
  assert.equal((await t.api('DELETE', '/api/me', { token: me.token, body: { password: PASSWORD, mode: 'now' } })).status, 200);
  assert.equal(await Widget.countDocuments({ owner: me.id }), 0);
  assert.equal(await Institution.countDocuments({ owner: me.id }), 0);
  assert.equal(await ClassGroup.countDocuments({ teacher: me.id }), 0);
  assert.equal(await Payment.countDocuments({ user: me.id }), 0);
});
