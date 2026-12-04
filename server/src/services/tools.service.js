// Live data cards in replies (phase D). The AI never states live numbers itself: it puts a widget
// in its reply, and the app fills it from here with real data.
//   weather   Open-Meteo (free, no key)      currency  Frankfurter / ECB rates (free, no key)
//   cricket   CricketData.org (free key: CRICKET_API_KEY; "not set up" without it)
// Only the city name or currency codes are sent to these services.
import { config } from '../config.js';
import { HttpError } from '../errors.js';
import { Message, Poll } from '../models/index.js';
import { loadChat } from './chat.service.js';

const realFetch = (...args) => fetch(...args);
let fetchImpl = realFetch;
const cache = new Map();
export function __setToolsFetch(fn) { fetchImpl = fn ?? realFetch; cache.clear(); }

async function cached(key, ms, load) {
  const hit = cache.get(key);
  if (hit && hit.until > Date.now()) return hit.value;
  const value = await load();
  cache.set(key, { value, until: Date.now() + ms });
  if (cache.size > 500) cache.delete(cache.keys().next().value);
  return value;
}

async function getJson(url, what) {
  let res;
  try {
    res = await fetchImpl(url, { headers: { accept: 'application/json', 'user-agent': 'LumenChat/1.0' }, signal: AbortSignal.timeout(8000) });
  } catch {
    throw new HttpError(503, 'tool_unavailable', `${what} is not responding right now`);
  }
  if (!res.ok) throw new HttpError(503, 'tool_unavailable', `${what} answered with an error (${res.status})`);
  return res.json();
}

// WMO weather codes -> words + emoji.
const WMO = [[0, '☀️ Clear'], [1, '🌤️ Mostly clear'], [2, '⛅ Partly cloudy'], [3, '☁️ Overcast'], [45, '🌫️ Fog'], [48, '🌫️ Fog'],
  [51, '🌦️ Light drizzle'], [53, '🌦️ Drizzle'], [55, '🌧️ Heavy drizzle'], [61, '🌧️ Light rain'], [63, '🌧️ Rain'], [65, '🌧️ Heavy rain'],
  [71, '🌨️ Light snow'], [73, '🌨️ Snow'], [75, '❄️ Heavy snow'], [80, '🌦️ Showers'], [81, '🌧️ Showers'], [82, '⛈️ Heavy showers'],
  [95, '⛈️ Thunderstorm'], [96, '⛈️ Thunderstorm, hail'], [99, '⛈️ Thunderstorm, hail']];
const describe = (code) => (WMO.findLast(([c]) => c <= code) ?? [0, 'Unknown'])[1];

// Weather from Open-Meteo first; when it is rate-limited or down, from wttr.in (also free, no key).
// Render's free servers share outgoing addresses with many other apps, so Open-Meteo answers 429
// there from time to time (seen live 2026-12-04) although it works from a home connection.
export async function weather(city) {
  const name = city.trim().slice(0, 80);
  return cached(`w:${name.toLowerCase()}`, 10 * 60_000, async () => {
    try {
      return await openMeteo(name);
    } catch (err) {
      if (err.code !== 'tool_unavailable') throw err;
      try { return await wttr(name); } catch (second) { throw second.code === 'place_not_found' ? second : err; }
    }
  });
}

async function openMeteo(name) {
  const geo = await getJson(`https://geocoding-api.open-meteo.com/v1/search?${new URLSearchParams({ name, count: '1', language: 'en', format: 'json' })}`, 'The weather service');
  const place = geo?.results?.[0];
  if (!place) throw new HttpError(404, 'place_not_found', `No place called "${name}" was found`);
  const f = await getJson(`https://api.open-meteo.com/v1/forecast?${new URLSearchParams({
    latitude: place.latitude, longitude: place.longitude, timezone: 'auto', forecast_days: '3',
    current: 'temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
  })}`, 'The weather service');
  return {
    place: [place.name, place.admin1, place.country].filter(Boolean).join(', '),
    time: f.current.time,
    current: {
      temperature: f.current.temperature_2m, feelsLike: f.current.apparent_temperature, humidity: f.current.relative_humidity_2m,
      wind: f.current.wind_speed_10m, summary: describe(f.current.weather_code),
    },
    days: f.daily.time.map((day, i) => ({
      day, summary: describe(f.daily.weather_code[i]), max: f.daily.temperature_2m_max[i], min: f.daily.temperature_2m_min[i],
      rainChance: f.daily.precipitation_probability_max?.[i] ?? null,
    })),
    source: { name: 'Open-Meteo', url: 'https://open-meteo.com/' },
  };
}

// wttr.in describes the weather in words (its codes differ from WMO), so the emoji comes from them.
const WORDS = [[/thunder/i, '⛈️'], [/snow|sleet|blizzard|ice/i, '❄️'], [/rain|drizzle|shower/i, '🌧️'], [/fog|mist|haze|smoke|dust/i, '🌫️'],
  [/overcast/i, '☁️'], [/partly|patchy/i, '⛅'], [/cloud/i, '☁️'], [/clear|sunny/i, '☀️']];
const fromWords = (text = '') => {
  const words = String(text).trim();
  if (!words) return 'Unknown';
  return `${(WORDS.find(([re]) => re.test(words)) ?? [null, '🌡️'])[1]} ${words[0].toUpperCase()}${words.slice(1).toLowerCase()}`;
};

async function wttr(name) {
  const w = await getJson(`https://wttr.in/${encodeURIComponent(name)}?format=j1`, 'The weather service');
  const now = w?.current_condition?.[0];
  const area = w?.nearest_area?.[0];
  if (!now || !area || !Array.isArray(w.weather)) throw new HttpError(404, 'place_not_found', `No place called "${name}" was found`);
  const value = (list) => list?.[0]?.value;
  return {
    place: [value(area.areaName), value(area.region), value(area.country)].filter(Boolean).join(', '),
    // wttr.in's j1 format has only the observation time in UTC ("02:21 PM"), with the date of day 1.
    time: now.observation_time ? `${w.weather[0]?.date ?? ''} ${now.observation_time} UTC`.trim() : null,
    current: {
      temperature: Number(now.temp_C), feelsLike: Number(now.FeelsLikeC), humidity: Number(now.humidity),
      wind: Number(now.windspeedKmph), summary: fromWords(value(now.weatherDesc)),
    },
    days: w.weather.map((d) => ({
      day: d.date,
      summary: fromWords(value((d.hourly?.[4] ?? d.hourly?.[0])?.weatherDesc)),
      max: Number(d.maxtempC), min: Number(d.mintempC),
      rainChance: d.hourly?.length ? Math.max(...d.hourly.map((h) => Number(h.chanceofrain) || 0)) : null,
    })),
    source: { name: 'wttr.in', url: 'https://wttr.in/' },
  };
}

export async function currency(from, to, amount = 1) {
  const a = from.toUpperCase();
  const b = to.toUpperCase();
  const data = await cached(`fx:${a}:${b}`, 60 * 60_000, () => getJson(`https://api.frankfurter.dev/v1/latest?${new URLSearchParams({ base: a, symbols: b })}`, 'The exchange-rate service'));
  const rate = data?.rates?.[b];
  if (!rate) throw new HttpError(404, 'unknown_currency', `No exchange rate for ${a} to ${b}`);
  return { from: a, to: b, amount, rate, converted: Math.round(amount * rate * 100) / 100, date: data.date, source: { name: 'Frankfurter (European Central Bank rates)', url: 'https://frankfurter.dev/' } };
}

export const cricketConfigured = () => Boolean(config.tools.cricketKey);

export async function cricket() {
  if (!cricketConfigured()) throw new HttpError(503, 'not_configured', 'Live cricket scores are not set up on this server yet');
  return cached('cricket', 2 * 60_000, async () => {
    const data = await getJson(`https://api.cricapi.com/v1/currentMatches?${new URLSearchParams({ apikey: config.tools.cricketKey, offset: '0' })}`, 'The cricket service');
    if (data?.status !== 'success') throw new HttpError(503, 'tool_unavailable', `The cricket service said: ${data?.reason ?? 'no data'}`);
    return {
      matches: (data.data ?? []).slice(0, 8).map((m) => ({
        name: m.name, status: m.status, venue: m.venue, date: m.date, type: m.matchType,
        score: (m.score ?? []).map((s) => ({ inning: s.inning, runs: s.r, wickets: s.w, overs: s.o })),
      })),
      source: { name: 'CricketData.org', url: 'https://cricketdata.org/' },
    };
  });
}

// ---------------------------------------------------------------------------------------------
// Polls inside replies: the AI writes a ```widget {"type":"poll",…}``` block; votes are stored here
// (one per person, can be changed), so everyone in a group room sees the same counts.

export function widgetsIn(content) {
  return [...String(content).matchAll(/```widget\s*\n([\s\S]*?)```/g)].map((m) => {
    try { return JSON.parse(m[1]); } catch { return null; }
  });
}

async function pollFor(user, chatId, messageId, index) {
  const chat = await loadChat(user, chatId);
  const m = await Message.findOne({ _id: messageId, conversation: chat._id, role: 'assistant' }, { content: 1 }).lean();
  // Phase J: index STORY_POLL is the story builder's "choices" block, voted on by the room.
  const { STORY_POLL, choicesPoll } = await import('./roomTools.service.js');
  const spec = m && (index === STORY_POLL ? choicesPoll(m.content) : widgetsIn(m.content)[index]);
  if (!spec || spec.type !== 'poll' || !Array.isArray(spec.options) || spec.options.length < 2) throw new HttpError(404, 'poll_not_found', 'That poll does not exist');
  const options = spec.options.slice(0, 10).map((o) => String(o).slice(0, 120));
  const poll = await Poll.findOneAndUpdate(
    { message: m._id, index },
    { $setOnInsert: { conversation: chat._id, question: String(spec.question ?? '').slice(0, 300), options: options.map((text) => ({ text, votes: [] })) } },
    { upsert: true, returnDocument: 'after' },
  );
  return { chat, poll };
}

const pollView = (poll, user) => ({
  messageId: String(poll.message), index: poll.index, question: poll.question,
  options: poll.options.map((o) => ({ text: o.text, votes: o.votes.length })),
  total: poll.options.reduce((n, o) => n + o.votes.length, 0),
  mine: poll.options.findIndex((o) => o.votes.some((v) => v.equals(user._id))),
});

export async function getPoll(user, chatId, messageId, index) {
  const { poll } = await pollFor(user, chatId, messageId, index);
  return pollView(poll, user);
}

export async function votePoll(user, chatId, messageId, index, option) {
  const { chat, poll } = await pollFor(user, chatId, messageId, index);
  if (option !== null && (option < 0 || option >= poll.options.length)) throw new HttpError(400, 'bad_option', 'That option does not exist');
  const mine = poll.options.findIndex((o) => o.votes.some((v) => v.equals(user._id)));
  for (const o of poll.options) o.votes = o.votes.filter((v) => !v.equals(user._id));
  // Voting for the same option again takes the vote back.
  if (option !== null && option !== mine) poll.options[option].votes.push(user._id);
  await poll.save();
  return { chatId: String(chat._id), poll: pollView(poll, user) };
}
