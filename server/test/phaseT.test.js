// Phase T: built for India — schemes, form helper, crop doctor, letters, calendar, farm weather,
// mandi prices, low-data mode.
import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer } from './helpers.js';
import { backgroundKind, extrasResponse, fakeGemini, isEmbedCall, embeddingResponse, jsonResponse, replyEvents, sseResponse } from './fakeGemini.js';
import { config } from '../src/config.js';
import { __setGeminiFetch } from '../src/ai/gemini.js';
import { flushBackground } from '../src/services/background.js';
import { __setIndiaFetch, checkSchemeLinks, sendIndiaReminder } from '../src/services/india.service.js';
import { IndiaReminder, Job, Notification, OfficialLetter, PhotoGuide, SchemeLink, Upload, Usage, User } from '../src/models/index.js';

let t;
before(async () => { t = await startTestServer(); });
after(() => t.stop());
afterEach(async () => {
  await flushBackground();
  __setGeminiFetch(null, null); __setIndiaFetch(null);
  config.india.dataGovKey = '';
  await SchemeLink.deleteMany({});
});

let seq = 0;
const signUp = async (name = 'Asha') => {
  const r = (await t.api('POST', '/api/auth/register', { body: { name, email: `pt${++seq}@example.com`, password: 'correct horse 1' } })).body;
  return { ...r, id: (await User.findOne({ email: r.user.email }))._id };
};
const lastText = (c) => c.body.input?.at(-1)?.content?.find((x) => x.type === 'text')?.text ?? '';
function ai(reply) {
  const f = fakeGemini((c) => {
    if (isEmbedCall(c)) return embeddingResponse(c);
    if (backgroundKind(c)) return extrasResponse();
    return sseResponse(replyEvents(reply(lastText(c), c)));
  });
  __setGeminiFetch(f.fn, async () => {});
  return f;
}
const messages = async (id) => (await Usage.findOne({ user: id }))?.messages ?? 0;
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40, 7)]);
const photo = (id) => Upload.create({ owner: id, mime: 'image/png', size: PNG.length, data: PNG, name: 'form.png' });

const farmer = { state: 'West Bengal', area: 'rural', age: 34, gender: 'female', occupation: 'farmer', income: '1to3', category: 'sc' };

test('scheme finder: rules match the answers; links that stop answering are hidden; explained from the cards only', async () => {
  const me = await signUp();
  const found = (await t.api('POST', '/api/india/schemes/find', { token: me.token, body: { answers: farmer } })).body;
  const ids = found.schemes.map((s) => s.id);
  for (const want of ['pm-kisan', 'pmfby', 'pm-jay', 'pmay-g', 'ujjwala', 'pmjjby', 'apy', 'eshram', 'swasthya-sathi', 'krishak-bandhu', 'lakshmir-bhandar']) assert.ok(ids.includes(want), want);
  for (const not of ['standup', 'ssy', 'nsp', 'pmay-u', 'kanyashree', 'udid']) assert.ok(!ids.includes(not), not);
  assert.ok(found.schemes.every((s) => /^https:\/\//.test(s.link) && s.why), 'every scheme has an official link and a reason');
  assert.equal(found.more.link, 'https://www.myscheme.gov.in/');
  // Another state: no West Bengal schemes.
  const up = (await t.api('POST', '/api/india/schemes/find', { token: me.token, body: { answers: { ...farmer, state: 'Uttar Pradesh' } } })).body.schemes.map((s) => s.id);
  assert.ok(!up.includes('krishak-bandhu') && up.includes('pm-kisan'));

  // The weekly link check: an unverifiable certificate is still "up"; refused or 404 is "down".
  __setIndiaFetch(async (url) => {
    if (url.includes('pmkisan')) throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'UNABLE_TO_VERIFY_LEAF_SIGNATURE' } });
    if (url.includes('wbkanyashree')) throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } });
    if (url.includes('krishakbandhu')) return new Response('gone', { status: 404 });
    return new Response('ok', { status: 200 });
  });
  assert.ok(await checkSchemeLinks() >= 25);
  assert.equal((await SchemeLink.findOne({ url: 'https://pmkisan.gov.in/' })).ok, true);
  const later = (await t.api('POST', '/api/india/schemes/find', { token: me.token, body: { answers: farmer } })).body;
  assert.ok(!later.schemes.some((s) => s.id === 'krishak-bandhu'), 'a dead link is hidden');
  assert.ok(later.schemes.some((s) => s.id === 'pm-kisan'));
  assert.equal(later.hidden, 1);
  const girl = (await t.api('POST', '/api/india/schemes/find', { token: me.token, body: { answers: { ...farmer, age: 15, occupation: 'student', income: '3to6' } } })).body;
  assert.ok(!girl.schemes.some((s) => s.id === 'kanyashree'));
  assert.equal(girl.hidden, 1);

  const f = ai(() => 'PM-KISAN: বছরে ৬০০০ টাকা।');
  const ex = await t.api('POST', '/api/india/schemes/explain', { token: me.token, body: { ids: ['pm-kisan'], language: 'bn', answers: farmer } });
  assert.equal(ex.body.text, 'PM-KISAN: বছরে ৬০০০ টাকা।');
  const prompt = lastText(f.calls.at(-1));
  assert.match(prompt, /in Bengali/);
  assert.match(prompt, /Official site: https:\/\/pmkisan\.gov\.in\//);
  assert.ok(!prompt.includes('Krishak'), 'only the picked schemes');
  assert.equal(await messages(me.id), 1);
});

test('form helper: a photo explained field by field; never a form → message given back; only your own photos', async () => {
  const me = await signUp();
  const up = await photo(me.id);
  const f = ai(() => JSON.stringify({ title: 'আয় শংসাপত্রের আবেদন', purpose: 'আয়ের প্রমাণপত্র', fields: [
    { label: 'Name of applicant', meaning: 'আবেদনকারীর নাম', howToFill: 'BLOCK LETTERS', example: 'RINA DAS', required: true },
    { meaning: 'no label: dropped' },
  ], documents: ['Ration card copy'], tips: ['Sign in blue ink'] }));
  const r = await t.api('POST', '/api/india/forms', { token: me.token, body: { uploadId: String(up._id), language: 'bn' } });
  assert.equal(r.status, 201);
  const call = f.calls.at(-1);
  const content = call.body.input.at(-1).content;
  assert.equal(content[0].type, 'image');
  assert.equal(content[0].mime_type, 'image/png');
  assert.match(lastText(call), /in Bengali.*Never copy Aadhaar, PAN, bank, phone/s);
  assert.equal(call.body.model, config.ai.gemini.model, 'the main model reads forms');
  assert.equal(r.body.guide.result.fields.length, 1);
  assert.equal(r.body.guide.result.fields[0].howToFill, 'BLOCK LETTERS');
  assert.equal((await Upload.findById(up._id)).purpose, 'generated', 'the photo is kept with its guide');
  assert.equal((await t.api('GET', '/api/india/forms', { token: me.token })).body.guides.length, 1);
  assert.equal(await messages(me.id), 1);

  ai(() => JSON.stringify({ notAForm: true, reason: 'a cat' }));
  const cat = await t.api('POST', '/api/india/forms', { token: me.token, body: { uploadId: String((await photo(me.id))._id), language: 'en' } });
  assert.equal(cat.body.error.code, 'not_a_form');
  assert.equal(await messages(me.id), 2, 'the AI answered, so the message counts');
  const other = await signUp('Ravi');
  assert.equal((await t.api('POST', '/api/india/forms', { token: other.token, body: { uploadId: String(up._id), language: 'en' } })).body.error.code, 'image_not_found');
  assert.equal((await t.api('DELETE', `/api/india/guides/${r.body.guide.id}`, { token: other.token })).status, 404);
  assert.equal((await t.api('DELETE', `/api/india/guides/${r.body.guide.id}`, { token: me.token })).status, 204);
});

test('crop doctor: a remedy card with the free Kisan Call Centre number; low confidence when unsure', async () => {
  const me = await signUp();
  const seen = {};
  ai((text) => {
    seen.text = text;
    return JSON.stringify({ crop: 'Paddy', healthy: false, problem: 'Leaf blast', confidence: 'very sure', signs: ['Diamond-shaped spots'], doNow: ['Remove badly hit leaves'], organic: ['Neem oil spray'], chemical: [{ name: 'Tricyclazole 75% WP', dose: 'As on the label', caution: 'Wear gloves' }], prevent: ['Balanced nitrogen'], seeExpert: 'If it spreads in 3 days' });
  });
  const r = await t.api('POST', '/api/india/farmer/crop', { token: me.token, body: { uploadId: String((await photo(me.id))._id), language: 'en', crop: 'paddy' } });
  assert.equal(r.status, 201);
  assert.match(seen.text, /farmer says it is paddy/);
  const res = r.body.guide.result;
  assert.equal(res.problem, 'Leaf blast');
  assert.equal(res.confidence, 'low', 'an unknown confidence is treated as low');
  assert.equal(res.chemical[0].name, 'Tricyclazole 75% WP');
  assert.deepEqual(res.helpline, { name: 'Kisan Call Centre', phone: '1800-180-1551', note: 'Free call, 6 am to 10 pm, in your language' });

  // Seen live: an unsure answer with a long "problem" sentence (it is the guide's title too).
  ai(() => JSON.stringify({ crop: 'Paddy', problem: 'The uploaded image is a drawing, not a photograph. '.repeat(6), confidence: 'low' }));
  const unsure = await t.api('POST', '/api/india/farmer/crop', { token: me.token, body: { uploadId: String((await photo(me.id))._id), language: 'en' } });
  assert.equal(unsure.status, 201);
  assert.ok(unsure.body.guide.title.length <= 150);
});

test('official letters: an RTI application in the right format and language; edit and delete', async () => {
  const me = await signUp();
  const f = ai(() => JSON.stringify({ title: 'RTI: road repair', body: 'প্রতি,\\nজন তথ্য আধিকারিক…' }));
  const r = await t.api('POST', '/api/india/letters', { token: me.token, body: {
    kind: 'rti', language: 'bn', to: 'Kolkata Municipal Corporation, Ward 12', facts: 'The road in front of my house was sanctioned for repair in 2025 but not done.', fromName: 'Asha Das',
  } });
  assert.equal(r.status, 201);
  const prompt = lastText(f.calls.at(-1));
  assert.match(prompt, /Right to Information \(RTI\) application in Bengali/);
  assert.match(prompt, /Section 6\(1\).*₹10 application fee.*30 days/s);
  assert.match(prompt, /never invent names, numbers, dates or events/);
  assert.match(prompt, /From: Asha Das, \[Your address\]/);
  assert.equal(r.body.letter.body, 'প্রতি,\nজন তথ্য আধিকারিক…', 'escaped line breaks become real ones');
  const edited = await t.api('PATCH', `/api/india/letters/${r.body.letter.id}`, { token: me.token, body: { body: 'Edited by hand' } });
  assert.equal(edited.body.letter.body, 'Edited by hand');
  const other = await signUp('Ravi');
  assert.equal((await t.api('PATCH', `/api/india/letters/${r.body.letter.id}`, { token: other.token, body: { title: 'x' } })).status, 404);
  assert.equal((await t.api('DELETE', `/api/india/letters/${r.body.letter.id}`, { token: me.token })).status, 204);
  assert.equal(await OfficialLetter.countDocuments({ user: me.id }), 0);
});

const ICS = ['BEGIN:VCALENDAR',
  'BEGIN:VEVENT', 'DTSTART;VALUE=DATE:20991102', 'SUMMARY:Diwali', 'DESCRIPTION:Public holiday', 'END:VEVENT',
  'BEGIN:VEVENT', 'DTSTART;VALUE=DATE:20991010', 'SUMMARY:Ramzan Id (tentative)', 'DESCRIPTION:Public holiday\\nDate is tentative', 'END:VEVENT',
  'BEGIN:VEVENT', 'DTSTART;VALUE=DATE:20991020', 'SUMMARY:Durga Puja (Maha Sapt', ' ami)', 'DESCRIPTION:Observance', 'END:VEVENT',
  'BEGIN:VEVENT', 'DTSTART;VALUE=DATE:20200101', 'SUMMARY:Old', 'DESCRIPTION:Observance', 'END:VEVENT',
  'END:VCALENDAR'].join('\r\n');

test('calendar: India holidays from the public calendar; reminders at 8 am IST the days before', async () => {
  const me = await signUp();
  let fetched = 0;
  __setIndiaFetch(async (url) => { fetched++; assert.match(url, /en\.indian%23holiday/); return new Response(ICS, { status: 200 }); });
  const h = (await t.api('GET', '/api/india/holidays?to=2099-12-31', { token: me.token })).body.holidays;
  assert.deepEqual(h.map((x) => [x.date, x.name, x.publicHoliday, x.tentative]), [
    ['2099-10-10', 'Ramzan Id', true, true], ['2099-10-20', 'Durga Puja (Maha Saptami)', false, false], ['2099-11-02', 'Diwali', true, false],
  ]);
  await t.api('GET', '/api/india/holidays?to=2099-12-31', { token: me.token });
  assert.equal(fetched, 1, 'cached');

  assert.equal((await t.api('POST', '/api/india/reminders', { token: me.token, body: { kind: 'exam', title: 'Old exam', date: '2020-01-01' } })).body.error.code, 'past_date');
  const date = new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10);
  const r = (await t.api('POST', '/api/india/reminders', { token: me.token, body: { kind: 'festival', title: 'Diwali', date, daysBefore: [1, 0] } })).body.reminder;
  const jobs = await Job.find({ uniqueKey: { $regex: `^india:${r.id}:` }, status: 'pending' }).sort({ runAt: 1 }).lean();
  assert.equal(jobs.length, 2);
  assert.equal(jobs[1].runAt.toISOString(), new Date(`${date}T08:00:00+05:30`).toISOString());
  assert.equal(jobs[0].runAt.toISOString(), new Date(new Date(`${date}T08:00:00+05:30`).getTime() - 86_400_000).toISOString());
  assert.equal((await t.api('POST', '/api/india/reminders', { token: me.token, body: { kind: 'festival', title: 'Diwali', date } })).body.error.code, 'already_added');
  await sendIndiaReminder({ id: r.id, n: 1 });
  assert.equal((await Notification.findOne({ user: me.id, kind: 'india' })).title, '🪔 Diwali tomorrow');
  assert.equal((await t.api('DELETE', `/api/india/reminders/${r.id}`, { token: me.token })).status, 204);
  assert.equal(await Job.countDocuments({ uniqueKey: { $regex: `^india:${r.id}:` }, status: 'pending' }), 0);
});

test('farmer: a 7-day forecast with spraying advice; mandi prices only with a data.gov.in key', async () => {
  const me = await signUp();
  const urls = [];
  __setIndiaFetch(async (url) => {
    urls.push(url);
    if (url.includes('geocoding')) return jsonResponse(200, { results: [{ name: 'Bardhaman', admin2: 'Purba Bardhaman', admin1: 'West Bengal', latitude: 23.2, longitude: 87.9 }] });
    if (url.includes('api.open-meteo.com')) return jsonResponse(200, { daily: { time: ['2026-11-27', '2026-11-28'], temperature_2m_max: [29, 39], temperature_2m_min: [16, 22], precipitation_sum: [8, 0], precipitation_probability_max: [80, 5], wind_speed_10m_max: [10, 25], relative_humidity_2m_mean: [80, 40] } });
    if (url.includes('api.data.gov.in')) return jsonResponse(200, { records: [
      { state: 'West Bengal', district: 'Bardhaman', market: 'Kalna', commodity: 'Rice', variety: 'Common', grade: 'FAQ', arrival_date: '25/11/2026', min_price: '2900', max_price: '3100', modal_price: '3000' },
      { state: 'West Bengal', district: 'Bardhaman', market: 'Burdwan', commodity: 'Rice', variety: 'Common', grade: 'FAQ', arrival_date: '26/11/2026', min_price: '2950', max_price: '3150', modal_price: '3050' },
      { market: 'Bad', modal_price: 'NR' },
    ] });
    return jsonResponse(404, {});
  });
  const w = (await t.api('GET', '/api/india/farmer/weather?place=Bardhaman', { token: me.token })).body;
  assert.equal(w.place, 'Bardhaman, Purba Bardhaman, West Bengal');
  assert.ok(urls[0].includes('countryCode=IN'));
  assert.match(w.days[0].advice[0], /^Rain likely: do not spray/);
  assert.deepEqual(w.days[1].advice, ['Windy: do not spray (it drifts).', 'Very hot: water in the early morning or evening; shade seedlings.']);

  assert.equal((await t.api('GET', '/api/india/farmer/status', { token: me.token })).body.mandi, false);
  assert.equal((await t.api('GET', '/api/india/farmer/mandi?state=West%20Bengal', { token: me.token })).body.error.code, 'not_configured');
  config.india.dataGovKey = 'test-data-gov-key';
  const m = (await t.api('GET', '/api/india/farmer/mandi?state=West%20Bengal&district=Bardhaman&commodity=Rice', { token: me.token })).body;
  assert.deepEqual(m.prices.map((p) => [p.market, p.date, p.modal]), [['Burdwan', '2026-11-26', 3050], ['Kalna', '2026-11-25', 3000]]);
  assert.equal(m.unit, '₹ per quintal');
  const q = new URL(urls.find((u) => u.includes('data.gov.in')));
  assert.equal(q.searchParams.get('filters[state.keyword]'), 'West Bengal');
  assert.equal(q.searchParams.get('filters[commodity]'), 'Rice');
  assert.ok(!JSON.stringify(m).includes('test-data-gov-key'), 'the key is never sent back');
});

test('farmer: in production mandi prices go through the Mumbai relay, with the key in a header', async () => {
  const me = await signUp();
  const calls = [];
  __setIndiaFetch(async (url, opts) => {
    calls.push({ url, opts });
    return jsonResponse(200, { records: [{ state: 'West Bengal', district: 'Jalpaiguri', market: 'Dhupguri', commodity: 'Potato', variety: 'Jyoti', grade: 'FAQ', arrival_date: '03/12/2026', min_price: '1400', max_price: '1600', modal_price: '1500' }] });
  });
  const before = { ...config.india };
  config.india.dataGovKey = 'test-data-gov-key';
  config.india.mandiRelay = 'https://lumen.example/relay/mandi';
  try {
    const m = (await t.api('GET', '/api/india/farmer/mandi?state=West%20Bengal&commodity=Potato', { token: me.token })).body;
    assert.deepEqual(m.prices.map((p) => [p.market, p.date, p.modal]), [['Dhupguri', '2026-12-03', 1500]]);
    const q = new URL(calls[0].url);
    assert.equal(q.origin + q.pathname, 'https://lumen.example/relay/mandi');
    assert.equal(q.searchParams.get('filters[commodity]'), 'Potato');
    assert.ok(!calls[0].url.includes('test-data-gov-key'), 'the key is not in the relay address');
    assert.equal(calls[0].opts.headers['x-data-gov-key'], 'test-data-gov-key');
  } finally {
    Object.assign(config.india, before);
  }
});

test('farmer: when Open-Meteo answers 429, the forecast comes from wttr.in instead', async () => {
  const me = await signUp();
  const urls = [];
  __setIndiaFetch(async (url) => {
    urls.push(url);
    if (url.includes('open-meteo.com')) return jsonResponse(429, { reason: 'Too many requests' });
    if (url.includes('Atlantis')) return jsonResponse(200, { nearest_area: [{ areaName: [{ value: 'Atlantic City' }], country: [{ value: 'United States of America' }] }], weather: [{ date: '2026-12-04', hourly: [] }] });
    // The real j1 shape (checked live 2026-12-04): strings, 8 three-hourly rows a day.
    const hour = (rain, mm, wind, hum) => ({ chanceofrain: String(rain), precipMM: String(mm), windspeedKmph: String(wind), humidity: String(hum) });
    return jsonResponse(200, {
      nearest_area: [{ areaName: [{ value: 'Mainaguri' }], region: [{ value: 'West Bengal' }], country: [{ value: 'India' }] }],
      weather: [
        { date: '2026-12-04', maxtempC: '26', mintempC: '14', hourly: [hour(0, '0.0', 3, 70), hour(10, '0.0', 6, 80)] },
        { date: '2026-12-05', maxtempC: '25', mintempC: '13', hourly: [hour(70, '2.5', 8, 85), hour(85, '3.1', 12, 95)] },
        { date: '2026-12-06', maxtempC: '27', mintempC: '7', hourly: [hour(0, '0.0', 22, 50)] },
      ],
    });
  });
  const res = await t.api('GET', '/api/india/farmer/weather?place=Jalpaiguri', { token: me.token });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const w = res.body;
  assert.equal(w.source.name, 'wttr.in');
  assert.equal(w.place, 'Mainaguri, West Bengal');
  assert.match(urls.at(-1), /^https:\/\/wttr\.in\/Jalpaiguri%2CIndia\?format=j1$/);
  assert.deepEqual(w.days.map((d) => [d.day, d.min, d.max, d.rain, d.rainChance, d.wind, d.humidity]), [
    ['2026-12-04', 14, 26, 0, 10, 6, 75], ['2026-12-05', 13, 25, 5.6, 85, 12, 90], ['2026-12-06', 7, 27, 0, 0, 22, 50]]);
  assert.deepEqual(w.days[0].advice, ['Calm and dry: a good day for spraying and field work.']);
  assert.match(w.days[1].advice[0], /^Rain likely/);
  assert.deepEqual(w.days[2].advice, ['Windy: do not spray (it drifts).', 'Cold night: protect the nursery and young plants from frost.']);
  // A place wttr.in finds outside India is "not found", as before.
  assert.equal((await t.api('GET', '/api/india/farmer/weather?place=Atlantis', { token: me.token })).body.error.code, 'place_not_found');
  // Both down: the first service's error, as before.
  __setIndiaFetch(async (url) => jsonResponse(url.includes('open-meteo.com') ? 429 : 503, {}));
  const down = await t.api('GET', '/api/india/farmer/weather?place=Siliguri', { token: me.token });
  assert.match(down.body.error.message, /answered 429/);
});

test('low-data mode: short answers when on; JSON is gzipped for browsers that accept it', async () => {
  const me = await signUp();
  assert.equal((await t.api('PATCH', '/api/me/settings', { token: me.token, body: { lowData: 'on' } })).body.user.settings.lowData, 'on');
  const f = ai(() => 'Short.');
  const chat = (await t.api('POST', '/api/chats', { token: me.token, body: {} })).body.chat;
  await t.api('POST', `/api/chats/${chat.id}/messages`, { token: me.token, body: { content: 'Explain photosynthesis' } });
  const call = f.calls.find((c) => !backgroundKind(c) && !isEmbedCall(c));
  assert.match(call.body.system_instruction, /LOW-DATA MODE: keep the answer short/);
  const find = (encoding) => fetch(`${t.base}/api/india/schemes/find`, { method: 'POST', headers: { authorization: `Bearer ${me.token}`, 'content-type': 'application/json', 'accept-encoding': encoding }, body: JSON.stringify({ answers: farmer }) });
  const res = await find('gzip');
  assert.equal(res.headers.get('content-encoding'), 'gzip');
  assert.ok((await res.json()).schemes.length > 5, 'the browser unzips it as usual');
  assert.equal((await find('identity')).headers.get('content-encoding'), null);
  // Small answers are not worth zipping.
  const small = await fetch(`${t.base}/api/india/schemes/options`, { headers: { authorization: `Bearer ${me.token}`, 'accept-encoding': 'gzip' } });
  assert.equal(small.headers.get('content-encoding'), null);
});

test('deleting the account removes guides, letters and reminders (and their jobs)', async () => {
  const me = await signUp();
  await PhotoGuide.create({ user: me.id, kind: 'form' });
  await OfficialLetter.create({ user: me.id, kind: 'rti', body: 'x' });
  const date = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);
  const r = (await t.api('POST', '/api/india/reminders', { token: me.token, body: { kind: 'exam', title: 'Board exam', date, daysBefore: [3] } })).body.reminder;
  assert.equal((await t.api('DELETE', '/api/me', { token: me.token, body: { password: 'correct horse 1', mode: 'now' } })).status, 200);
  for (const M of [PhotoGuide, OfficialLetter, IndiaReminder]) assert.equal(await M.countDocuments({ user: me.id }), 0, M.modelName);
  assert.equal(await Job.countDocuments({ uniqueKey: `india:${r.id}:3`, status: 'pending' }), 0);
});
