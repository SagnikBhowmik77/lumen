import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer } from './helpers.js';
import { backgroundKind, extrasResponse, fakeGemini, jsonResponse, replyEvents, sseResponse } from './fakeGemini.js';
import { __setGeminiFetch } from '../src/ai/gemini.js';
import { config } from '../src/config.js';
import { flushBackground } from '../src/services/background.js';
import { __setToolsFetch, widgetsIn } from '../src/services/tools.service.js';

let t;
before(async () => { t = await startTestServer(); });
after(() => t.stop());
afterEach(async () => { await flushBackground(); __setGeminiFetch(null, null); __setToolsFetch(null); config.tools.cricketKey = ''; });

let seq = 0;
const signUp = async (name = 'Asha') => (await t.api('POST', '/api/auth/register', { body: { name, email: `pd${++seq}@example.com`, password: 'correct horse 1' } })).body;
const POLL_REPLY = 'Let us decide.\n\n```widget\n{"type":"poll","question":"Where shall we go?","options":["Darjeeling","Puri","Sundarbans"]}\n```';

test('weather card: real-shaped data from Open-Meteo, city not found, service down', async () => {
  const { token } = await signUp();
  const urls = [];
  __setToolsFetch(async (url) => {
    urls.push(url);
    if (url.includes('geocoding')) return url.includes('Nowhereville') ? jsonResponse(200, {}) : jsonResponse(200, { results: [{ name: 'Kolkata', admin1: 'West Bengal', country: 'India', latitude: 22.56, longitude: 88.36 }] });
    return jsonResponse(200, {
      current: { time: '2026-11-24T18:15', temperature_2m: 24.1, apparent_temperature: 26.9, relative_humidity_2m: 74, wind_speed_10m: 4.7, weather_code: 0 },
      daily: { time: ['2026-11-24', '2026-11-25'], weather_code: [2, 63], temperature_2m_max: [29, 27], temperature_2m_min: [18, 19], precipitation_probability_max: [5, 70] },
    });
  });
  const res = await t.api('GET', '/api/tools/weather?city=Kolkata', { token });
  assert.equal(res.status, 200);
  assert.equal(res.body.place, 'Kolkata, West Bengal, India');
  assert.deepEqual([res.body.current.temperature, res.body.current.summary], [24.1, '☀️ Clear']);
  assert.deepEqual(res.body.days.map((d) => d.summary), ['⛅ Partly cloudy', '🌧️ Rain']);
  assert.match(urls[1], /latitude=22\.56/);
  // Cached for 10 minutes: no second call to the service.
  await t.api('GET', '/api/tools/weather?city=kolkata', { token });
  assert.equal(urls.length, 2);
  assert.equal((await t.api('GET', '/api/tools/weather?city=Nowhereville', { token })).body.error.code, 'place_not_found');
  __setToolsFetch(async () => { throw new Error('down'); });
  assert.equal((await t.api('GET', '/api/tools/weather?city=Delhi', { token })).body.error.code, 'tool_unavailable');
  assert.equal((await t.api('GET', '/api/tools/weather?city=Delhi')).status, 401);
});

test('weather card: when Open-Meteo is rate-limited (429), wttr.in answers instead', async () => {
  const { token } = await signUp();
  const urls = [];
  __setToolsFetch(async (url) => {
    urls.push(url);
    if (url.includes('open-meteo.com')) return jsonResponse(429, { reason: 'Too many requests' });
    return jsonResponse(200, {
      // The real j1 shape (checked live 2026-12-04): observation_time in UTC, no local date-time.
      current_condition: [{ temp_C: '21', FeelsLikeC: '21', humidity: '73', windspeedKmph: '7', observation_time: '02:21 PM', weatherDesc: [{ value: 'Smoky haze' }] }],
      nearest_area: [{ areaName: [{ value: 'Calcutta' }], region: [{ value: 'West Bengal' }], country: [{ value: 'India' }] }],
      weather: [
        { date: '2026-12-04', maxtempC: '27', mintempC: '17', hourly: [{ chanceofrain: '0', weatherDesc: [{ value: 'Sunny' }] }] },
        { date: '2026-12-05', maxtempC: '26', mintempC: '16', hourly: [{ chanceofrain: '10' }, { chanceofrain: '40' }, {}, {}, { chanceofrain: '20', weatherDesc: [{ value: 'Patchy rain nearby' }] }] },
      ],
    });
  });
  const res = await t.api('GET', '/api/tools/weather?city=Kolkata', { token });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.source.name, 'wttr.in');
  assert.equal(res.body.place, 'Calcutta, West Bengal, India');
  assert.equal(res.body.time, '2026-12-04 02:21 PM UTC');
  assert.deepEqual([res.body.current.temperature, res.body.current.humidity, res.body.current.summary], [21, 73, '🌫️ Smoky haze']);
  assert.deepEqual(res.body.days.map((d) => [d.summary, d.max, d.rainChance]), [['☀️ Sunny', 27, 0], ['🌧️ Patchy rain nearby', 26, 40]]);
  assert.match(urls.at(-1), /^https:\/\/wttr\.in\/Kolkata\?format=j1$/);
  // Both services failing still reports the first service's error, as before.
  __setToolsFetch(async (url) => jsonResponse(url.includes('open-meteo.com') ? 429 : 503, {}));
  const down = await t.api('GET', '/api/tools/weather?city=Pune', { token });
  assert.equal(down.body.error.code, 'tool_unavailable');
  assert.match(down.body.error.message, /\(429\)/);
});

test('currency card: ECB rates via Frankfurter; codes checked', async () => {
  const { token } = await signUp();
  __setToolsFetch(async (url) => (url.includes('symbols=XYZ') ? jsonResponse(200, { rates: {} }) : jsonResponse(200, { base: 'USD', date: '2026-11-23', rates: { INR: 92.92 } })));
  const res = await t.api('GET', '/api/tools/currency?from=usd&to=inr&amount=100', { token });
  assert.deepEqual([res.body.rate, res.body.converted, res.body.date], [92.92, 9292, '2026-11-23']);
  assert.equal((await t.api('GET', '/api/tools/currency?from=USD&to=XYZ', { token })).body.error.code, 'unknown_currency');
  assert.equal((await t.api('GET', '/api/tools/currency?from=US&to=INR', { token })).status, 400);
});

test('cricket card: honestly "not set up" without a key; live matches with one', async () => {
  const { token } = await signUp();
  const off = await t.api('GET', '/api/tools/cricket', { token });
  assert.deepEqual([off.status, off.body.error.code], [503, 'not_configured']);
  config.tools.cricketKey = 'test-cricket-key';
  __setToolsFetch(async (url) => {
    assert.match(url, /apikey=test-cricket-key/);
    return jsonResponse(200, { status: 'success', data: [{ name: 'India vs Australia, 2nd Test', status: 'India need 120 runs', matchType: 'test', score: [{ inning: 'India Inning 1', r: 320, w: 6, o: 88.2 }] }] });
  });
  const on = await t.api('GET', '/api/tools/cricket', { token });
  assert.equal(on.body.matches[0].name, 'India vs Australia, 2nd Test');
  assert.deepEqual(on.body.matches[0].score[0], { inning: 'India Inning 1', runs: 320, wickets: 6, overs: 88.2 });
});

test('polls in replies: one vote each, change or take back, shared with room members', async () => {
  const owner = await signUp('Asha');
  const fake = fakeGemini((call) => (backgroundKind(call) ? extrasResponse() : sseResponse(replyEvents(POLL_REPLY))));
  __setGeminiFetch(fake.fn, async () => {});
  const chat = (await t.api('POST', '/api/chats', { token: owner.token, body: {} })).body.chat;
  const sent = await t.api('POST', `/api/chats/${chat.id}/messages`, { token: owner.token, body: { content: 'Help us pick a trip' } });
  // The rich-reply rules went to the AI.
  assert.match(fake.calls.find((c) => !backgroundKind(c)).body.system_instruction, /never state current weather, exchange rates or cricket scores yourself/);
  assert.deepEqual(widgetsIn(sent.body.reply.content)[0].options, ['Darjeeling', 'Puri', 'Sundarbans']);
  const url = `/api/chats/${chat.id}/messages/${sent.body.reply.id}/polls/0`;
  let poll = (await t.api('GET', url, { token: owner.token })).body.poll;
  assert.deepEqual([poll.question, poll.total, poll.mine], ['Where shall we go?', 0, -1]);
  poll = (await t.api('POST', `${url}/vote`, { token: owner.token, body: { option: 0 } })).body.poll;
  assert.deepEqual([poll.options[0].votes, poll.mine], [1, 0]);
  poll = (await t.api('POST', `${url}/vote`, { token: owner.token, body: { option: 2 } })).body.poll;
  assert.deepEqual(poll.options.map((o) => o.votes), [0, 0, 1]);
  poll = (await t.api('POST', `${url}/vote`, { token: owner.token, body: { option: 2 } })).body.poll;
  assert.deepEqual([poll.total, poll.mine], [0, -1]);

  const friend = await signUp('Ravi');
  assert.equal((await t.api('GET', url, { token: friend.token })).status, 404);
  const invite = await t.api('POST', `/api/chats/${chat.id}/room/invite`, { token: owner.token });
  await t.api('POST', `/api/rooms/join/${invite.body.token}`, { token: friend.token });
  await t.api('POST', `${url}/vote`, { token: friend.token, body: { option: 1 } });
  await t.api('POST', `${url}/vote`, { token: owner.token, body: { option: 1 } });
  poll = (await t.api('GET', url, { token: owner.token })).body.poll;
  assert.deepEqual([poll.options[1].votes, poll.mine], [2, 1]);
  assert.equal((await t.api('GET', `/api/chats/${chat.id}/messages/${sent.body.reply.id}/polls/3`, { token: owner.token })).body.error.code, 'poll_not_found');
  assert.equal((await t.api('POST', `${url}/vote`, { token: owner.token, body: { option: 7 } })).body.error.code, 'bad_option');
});
