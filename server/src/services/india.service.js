// Phase T: built for India.
//   Form helper: a photo of a government form → every field explained, in English, Bengali or Hindi.
//   Scheme finder: a few answers → matching schemes, each with its official link (checked weekly).
//   Official letters: RTI applications, complaints, bank / school / police letters.
//   Calendar: India's festivals and holidays (Google's public calendar), exam countdowns, reminders.
//   Farmer mode: crop-photo help, a 7-day farm forecast with spraying advice (Open-Meteo), and
//     mandi prices from data.gov.in (off until DATA_GOV_IN_KEY is set).
// Every AI request here uses one message of the daily limit, given back if it fails.
import { config } from '../config.js';
import { HttpError } from '../errors.js';
import { getProvider } from '../ai/provider.js';
import { IndiaReminder, OfficialLetter, PhotoGuide, SchemeLink, Upload } from '../models/index.js';
import { MORE, SCHEMES, STATES } from '../data/schemes.js';
import { firstJson } from './trust.service.js';
import { reserveMessage, recordReply, releaseMessage } from './usage.service.js';
import { signedUrl } from './upload.service.js';
import { cancelJobs, scheduleJob } from './jobs.service.js';
import './jobKinds.js';

const DAY_MS = 86_400_000;
const LANG = { en: 'English', bn: 'Bengali (বাংলা)', hi: 'Hindi (हिन्दी)' };
export const KISAN_CALL_CENTRE = { name: 'Kisan Call Centre', phone: '1800-180-1551', note: 'Free call, 6 am to 10 pm, in your language' };
const clip = (t, n) => { const s = String(t ?? '').trim(); return s.length > n ? `${s.slice(0, n - 10)}…` : s; };
const list = (v, n, each = 300) => (Array.isArray(v) ? v : []).map((x) => (typeof x === 'string' ? clip(x, each) : x)).filter(Boolean).slice(0, n);

let fetcher = (...a) => fetch(...a);
const cache = new Map();
export function __setIndiaFetch(fn) { fetcher = fn ?? ((...a) => fetch(...a)); cache.clear(); }
async function cached(key, ms, make) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ms) return hit.value;
  const value = await make();
  cache.set(key, { at: Date.now(), value });
  return value;
}

// One AI request that counts as one message of the daily limit.
async function ask(user, { system, text, media, fast = true, maxOutputTokens = 3000 }) {
  const { day } = await reserveMessage(user);
  try {
    const r = await getProvider().streamChat({ user, fast, maxOutputTokens, system, turns: [{ role: 'user', text, ...(media && { media }) }] });
    await recordReply(user, day, r.usage ?? {});
    return r.text;
  } catch (err) {
    await releaseMessage(user, day, { failed: true });
    throw err;
  }
}

async function photo(user, uploadId) {
  const up = await Upload.findOne({ _id: uploadId, owner: user._id, mime: /^image\// }).select('+data').lean();
  if (!up) throw new HttpError(404, 'image_not_found', 'That photo is missing. Add it again.');
  return { up, media: [{ type: 'image', data: Buffer.from(up.data.buffer ?? up.data).toString('base64'), mime_type: up.mime }] };
}

const serializeGuide = (g) => ({ id: String(g._id), kind: g.kind, title: g.title, language: g.language, result: g.result, imageUrl: g.upload ? signedUrl(g.upload) : null, createdAt: g.createdAt });
// The photo is kept with its guide (not cleaned up as an unsent chat picture).
async function keepUpload(id) { await Upload.updateOne({ _id: id }, { $set: { purpose: 'generated' } }); }

// ---------------------------------------------------------------------------------------------
// Government form helper

export async function explainForm(user, { uploadId, language }) {
  const { up, media } = await photo(user, uploadId);
  const text = await ask(user, {
    fast: false, maxOutputTokens: 6000, media,
    system: 'You help people in India understand official forms. You explain; you never fill in anyone\'s personal details. Reply with one JSON object only.',
    text: `Look at this photo of a form. Write everything in ${LANG[language]} (keep the printed field labels as they are written on the form).
{"title": "the form's name", "purpose": "what the form is for, in 1-2 lines", "fields": [{"label": "the field label as printed", "meaning": "what it asks for", "howToFill": "what to write and how (format such as DD/MM/YYYY, block letters, tick one box…)", "example": "a made-up example (never a real number from the photo)", "required": true}], "documents": ["documents usually attached"], "tips": ["common mistakes to avoid"], "submitTo": "where it is submitted, if printed on the form, else ''"}
Go through the fields in the order they appear. If something is not readable, say so in "meaning". If the photo is not a form, reply {"notAForm": true, "reason": "what the photo shows"}. Never copy Aadhaar, PAN, bank, phone or other numbers from the photo into your answer.`,
  });
  const j = firstJson(text);
  if (!j) throw new HttpError(502, 'ai_unreadable', 'The AI could not read that photo clearly. Try a sharper, well-lit photo of the whole page.');
  if (j.notAForm) throw new HttpError(422, 'not_a_form', `That does not look like a form${j.reason ? `: ${clip(j.reason, 200)}` : ''}.`);
  const result = {
    title: clip(j.title, 150), purpose: clip(j.purpose, 600), submitTo: clip(j.submitTo, 300),
    fields: list(j.fields, 80).filter((f) => f?.label).map((f) => ({ label: clip(f.label, 150), meaning: clip(f.meaning, 500), howToFill: clip(f.howToFill, 500), example: clip(f.example, 150), required: Boolean(f.required) })),
    documents: list(j.documents, 20), tips: list(j.tips, 15),
  };
  if (!result.fields.length) throw new HttpError(422, 'no_fields', 'No fields could be read. Try a sharper photo of the whole page.');
  await keepUpload(up._id);
  return serializeGuide(await PhotoGuide.create({ user: user._id, kind: 'form', title: result.title || 'Form', language, upload: up._id, result }));
}

// ---------------------------------------------------------------------------------------------
// Farmer: crop photo

export async function cropDoctor(user, { uploadId, language, crop = '' }) {
  const { up, media } = await photo(user, uploadId);
  const text = await ask(user, {
    fast: false, maxOutputTokens: 4000, media,
    system: 'You are an agricultural extension officer in India helping a farmer from a photo. Be practical and honest about uncertainty. Reply with one JSON object only.',
    text: `Look at this photo of a crop or plant${crop ? ` (the farmer says it is ${clip(crop, 60)})` : ''}. Write everything in ${LANG[language]}.
{"crop": "the crop", "healthy": false, "problem": "the most likely problem, or that it looks healthy", "confidence": "high | medium | low", "signs": ["what in the photo points to it"], "doNow": ["first steps today"], "organic": ["organic / low-cost remedies"], "chemical": [{"name": "commonly used active ingredient", "dose": "follow the label; typical dose if standard", "caution": "safety: gloves, mask, waiting days before harvest"}], "prevent": ["how to prevent it next time"], "seeExpert": "when to show it to the local Krishi Vigyan Kendra or agriculture officer"}
If the photo is unclear or you are not sure, say so, set confidence to "low" and suggest showing it to an expert. If it is not a plant, reply {"notAPlant": true}.`,
  });
  const j = firstJson(text);
  if (!j) throw new HttpError(502, 'ai_unreadable', 'The AI could not read that photo clearly. Try a closer photo of the leaves in daylight.');
  if (j.notAPlant) throw new HttpError(422, 'not_a_plant', 'That does not look like a crop or plant. Take a close photo of the affected leaves or fruit.');
  const result = {
    crop: clip(j.crop, 80), healthy: Boolean(j.healthy), problem: clip(j.problem, 300), confidence: ['high', 'medium', 'low'].includes(j.confidence) ? j.confidence : 'low',
    signs: list(j.signs, 8), doNow: list(j.doNow, 8), organic: list(j.organic, 8), prevent: list(j.prevent, 8), seeExpert: clip(j.seeExpert, 400),
    chemical: list(j.chemical, 6).filter((c) => c?.name).map((c) => ({ name: clip(c.name, 120), dose: clip(c.dose, 200), caution: clip(c.caution, 300) })),
    helpline: KISAN_CALL_CENTRE,
  };
  await keepUpload(up._id);
  // Seen live: an unsure answer's "problem" can be a 200+ character sentence; the title is short.
  return serializeGuide(await PhotoGuide.create({ user: user._id, kind: 'crop', title: clip(result.problem || result.crop || 'Crop check', 150), language, upload: up._id, result }));
}

export async function listGuides(user, kind) {
  return (await PhotoGuide.find({ user: user._id, ...(kind && { kind }) }).sort({ createdAt: -1 }).limit(30)).map(serializeGuide);
}
export async function deleteGuide(user, id) {
  const g = await PhotoGuide.findOneAndDelete({ _id: id, user: user._id });
  if (!g) throw new HttpError(404, 'guide_not_found', 'That does not exist');
  if (g.upload) await Upload.deleteOne({ _id: g.upload, owner: user._id, conversation: null });
}

// ---------------------------------------------------------------------------------------------
// Scheme finder

// Every official link, re-checked weekly. A site that answers (even with a certificate chain Node
// cannot verify — seen live on several .gov.in sites that open fine in browsers) counts as up;
// a missing domain, a refused connection, a timeout or a 404 counts as down.
export async function checkSchemeLinks() {
  const urls = [...new Set([...SCHEMES.map((s) => s.link), MORE.link])];
  for (const url of urls) {
    let ok;
    let status;
    try {
      const r = await fetcher(url, { headers: { 'user-agent': 'Mozilla/5.0 (Lumen link check)' }, redirect: 'follow', signal: AbortSignal.timeout(20_000) });
      ok = r.status < 400 || [401, 403, 405, 429].includes(r.status);
      status = `HTTP ${r.status}`;
    } catch (err) {
      const code = String(err.cause?.code ?? err.name ?? 'error');
      ok = /CERT|SIGNATURE|SSL|TLS|LEAF|ISSUER/i.test(code);
      status = code;
    }
    await SchemeLink.updateOne({ url }, { $set: { ok, status: clip(status, 110), checkedAt: new Date() } }, { upsert: true });
  }
  return urls.length;
}

export async function ensureSchemeLinkCheck() {
  await scheduleJob('scheme-links', new Date(Date.now() + 60_000), {}, { uniqueKey: 'scheme-links' });
}

export async function findSchemes(answers) {
  const links = new Map((await SchemeLink.find({}).lean()).map((l) => [l.url, l]));
  const matched = SCHEMES.filter((s) => !s.state || s.state === answers.state)
    .map((s) => ({ s, why: s.check(answers) }))
    .filter((x) => x.why);
  const shown = matched.filter(({ s }) => links.get(s.link)?.ok !== false);
  return {
    schemes: shown.map(({ s, why }) => ({ id: s.id, name: s.name, level: s.level, state: s.state ?? null, ministry: s.ministry, benefit: s.benefit, link: s.link, also: s.also ?? null, why })),
    hidden: matched.length - shown.length,
    more: MORE,
    checkedAt: [...links.values()].reduce((a, l) => (l.checkedAt > a ? l.checkedAt : a), null),
  };
}

export const schemeOptions = () => ({ states: STATES, total: SCHEMES.length });

// In Bengali or Hindi (or plain English), only from the scheme cards Lumen has.
export async function explainSchemes(user, { ids, language, answers }) {
  const picked = SCHEMES.filter((s) => ids.includes(s.id));
  if (!picked.length) throw new HttpError(400, 'no_schemes', 'Pick at least one scheme');
  const cards = picked.map((s) => `- ${s.name} (${s.ministry}): ${s.benefit} Why it may fit: ${s.check(answers) || 'see the official site'}. Official site: ${s.link}`).join('\n');
  const text = await ask(user, {
    system: 'You explain Indian government schemes simply. Use only the information given; do not add amounts, dates or rules that are not in it.',
    text: `Explain these schemes in ${LANG[language]}, simply, for someone who is not used to government websites. For each: what it gives, why it may fit them, and the first step (open the official site, or visit the nearest Common Service Centre / bank / block office if they need help). Keep the official links exactly as given. End with one line: rules and amounts change, so confirm on the official site before applying.\n\n${cards}`,
  });
  return { text: clip(text, 12_000) };
}

// ---------------------------------------------------------------------------------------------
// Official letters

const LETTER_GUIDE = {
  rti: 'An application under Section 6(1) of the Right to Information Act, 2005, addressed "To, The Public Information Officer (PIO)" of the named office. Ask for information as numbered, specific points (documents, certified copies, dates, status, file notings), never "why" questions or opinions. Mention the ₹10 application fee and how it is paid (postal order / demand draft / court-fee stamp, or online at rtionline.gov.in for central government offices; people below the poverty line are exempt with a copy of their BPL card). Ask for the information within 30 days as under Section 7(1). End with name, address, date, place and a signature line.',
  complaint: 'A formal complaint to the right local authority (municipality, panchayat, ward or block office). State the problem, where, since when, any earlier complaints (with dates or numbers if given), and exactly what action is requested by when.',
  police: 'A written complaint to the Officer-in-Charge of the named police station. Facts in order: date, time and place, what happened, people involved, and items with descriptions. Request that the complaint be registered (FIR or General Diary as appropriate) and a copy or receipt be given.',
  bank: 'A letter to the Branch Manager of the named bank branch about the issue (account, card, KYC, wrong debit, loan). Write account and card numbers only as placeholders like [Account number].',
  school: 'A letter to the Principal / Head Teacher (leave, transfer certificate, fee concession, certificate request). Polite and short.',
  employer: 'A letter to the manager or HR (leave, resignation, salary or experience certificate). Professional and short.',
  consumer: 'A complaint or notice to the company about a faulty product or poor service: what was bought, when, the problem, what was already tried, and the remedy wanted (repair, replacement, refund) within a reasonable time. Mention that otherwise they may approach the National Consumer Helpline (1915, consumerhelpline.gov.in) or the consumer commission under the Consumer Protection Act, 2019.',
  utility: 'A complaint to the electricity, water or gas supply office: consumer number as a placeholder, the address, the problem and since when, and the action requested.',
  other: 'A formal letter for the purpose described.',
};

const serializeLetter = (l) => ({ id: String(l._id), kind: l.kind, language: l.language, title: l.title, body: l.body, createdAt: l.createdAt, updatedAt: l.updatedAt });

export async function draftLetter(user, { kind, language, to, subject = '', facts, fromName = '', fromAddress = '', place = '' }) {
  if (await OfficialLetter.countDocuments({ user: user._id }) >= 100) throw new HttpError(409, 'too_many', 'You can keep up to 100 letters. Delete some first.');
  const today = new Intl.DateTimeFormat('en-IN', { timeZone: config.timeZone, day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date());
  const text = await ask(user, {
    fast: false, maxOutputTokens: 3000,
    system: 'You draft formal letters and applications used in India, in the correct official format. Reply with one JSON object only.',
    text: `Write a ${kind === 'rti' ? 'Right to Information (RTI) application' : 'formal letter'} in ${LANG[language]}.
How it should be: ${LETTER_GUIDE[kind]}
To: ${clip(to, 300)}
${subject ? `Subject: ${clip(subject, 200)}\n` : ''}What it is about (from the person): ${clip(facts, 3000)}
From: ${clip(fromName, 100) || '[Your name]'}, ${clip(fromAddress, 300) || '[Your address]'}
Place: ${clip(place, 80) || '[Place]'}; Date: ${today}
Use only the facts given. Put anything missing in [square brackets] for the person to fill in; never invent names, numbers, dates or events. Never write out full ID or account numbers.
Reply as {"title": "a short title for their list", "body": "the full letter as plain text with line breaks (no markdown)"}`,
  });
  const j = firstJson(text);
  if (!j?.body) throw new HttpError(502, 'ai_unreadable', 'The AI did not write a usable letter. Try again.');
  return serializeLetter(await OfficialLetter.create({ user: user._id, kind, language, title: clip(j.title || subject || kind, 150), body: clip(String(j.body).replace(/\\n/g, '\n'), 19_000) }));
}

export async function listLetters(user) {
  return (await OfficialLetter.find({ user: user._id }).sort({ updatedAt: -1 }).limit(100)).map(serializeLetter);
}
export async function updateLetter(user, id, { title, body }) {
  const l = await OfficialLetter.findOneAndUpdate({ _id: id, user: user._id }, { $set: { ...(title !== undefined && { title }), ...(body !== undefined && { body }) } }, { returnDocument: 'after' });
  if (!l) throw new HttpError(404, 'letter_not_found', 'That letter does not exist');
  return serializeLetter(l);
}
export async function deleteLetter(user, id) {
  const r = await OfficialLetter.deleteOne({ _id: id, user: user._id });
  if (!r.deletedCount) throw new HttpError(404, 'letter_not_found', 'That letter does not exist');
}

// ---------------------------------------------------------------------------------------------
// Calendar: festivals and holidays, exam countdowns, reminders

const HOLIDAY_ICS = 'https://calendar.google.com/calendar/ical/en.indian%23holiday%40group.v.calendar.google.com/public/basic.ics';
const todayIST = () => new Intl.DateTimeFormat('en-CA', { timeZone: config.timeZone }).format(new Date());
const unfold = (ics) => ics.replace(/\r?\n[ \t]/g, '');

export async function holidays({ from, to } = {}) {
  const all = await cached('holidays', 12 * 3600_000, async () => {
    const r = await fetcher(HOLIDAY_ICS, { signal: AbortSignal.timeout(15_000) });
    if (!r.ok) throw new HttpError(502, 'calendar_unavailable', 'The holiday calendar could not be loaded right now');
    return unfold(await r.text()).split('BEGIN:VEVENT').slice(1).map((e) => {
      const d = /DTSTART;VALUE=DATE:(\d{4})(\d{2})(\d{2})/.exec(e);
      const name = /\nSUMMARY:(.*)/.exec(e)?.[1]?.replace(/\\,/g, ',').trim();
      const desc = /\nDESCRIPTION:(.*)/.exec(e)?.[1] ?? '';
      if (!d || !name) return null;
      return { date: `${d[1]}-${d[2]}-${d[3]}`, name: name.replace(/\s*\(tentative\)/i, ''), publicHoliday: /^Public holiday/i.test(desc), tentative: /tentative/i.test(`${name} ${desc}`) };
    }).filter(Boolean).sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
  });
  const start = from ?? todayIST();
  const end = to ?? new Date(Date.now() + 400 * DAY_MS).toISOString().slice(0, 10);
  return { holidays: all.filter((h) => h.date >= start && h.date <= end), source: { name: 'Google Calendar: Holidays in India', url: 'https://calendar.google.com/' } };
}

const serializeReminder = (r) => ({ id: String(r._id), kind: r.kind, title: r.title, date: r.date, daysBefore: r.daysBefore });
const remindAt = (date, n) => new Date(new Date(`${date}T08:00:00+05:30`).getTime() - n * DAY_MS);

export async function listReminders(user) {
  return (await IndiaReminder.find({ user: user._id, date: { $gte: todayIST() } }).sort({ date: 1 })).map(serializeReminder);
}

export async function addReminder(user, { kind, title, date, daysBefore }) {
  if (date < todayIST()) throw new HttpError(400, 'past_date', 'That date has already gone');
  if (date > new Date(Date.now() + 2 * 366 * DAY_MS).toISOString().slice(0, 10)) throw new HttpError(400, 'too_far', 'Pick a date within two years');
  if (await IndiaReminder.countDocuments({ user: user._id, date: { $gte: todayIST() } }) >= 40) throw new HttpError(409, 'too_many', 'You can have up to 40 reminders');
  let r;
  try {
    r = await IndiaReminder.create({ user: user._id, kind, title, date, daysBefore: [...new Set(daysBefore)].sort((a, b) => b - a) });
  } catch (err) {
    if (err.code === 11000) throw new HttpError(409, 'already_added', 'You already have that reminder');
    throw err;
  }
  for (const n of r.daysBefore) {
    const at = remindAt(date, n);
    if (at > new Date()) await scheduleJob('india-reminder', at, { id: String(r._id), n }, { user: user._id, uniqueKey: `india:${r._id}:${n}` });
  }
  return serializeReminder(r);
}

export async function removeReminder(user, id) {
  const r = await IndiaReminder.findOneAndDelete({ _id: id, user: user._id });
  if (!r) throw new HttpError(404, 'reminder_not_found', 'That reminder does not exist');
  for (const n of r.daysBefore) await cancelJobs({ uniqueKey: `india:${r._id}:${n}` });
}

// The timed job.
export async function sendIndiaReminder({ id, n }) {
  const r = await IndiaReminder.findById(id);
  if (!r) return;
  const { notify } = await import('./notification.service.js');
  const when = n === 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`;
  const title = r.kind === 'exam' ? `📝 ${r.title} ${n === 0 ? 'is today. All the best!' : when}` : `🪔 ${r.title} ${when}`;
  await notify({ _id: r.user }, { kind: 'india', title: clip(title, 118), body: r.date, url: '/india?tab=calendar' });
}

// ---------------------------------------------------------------------------------------------
// Farmer: weather and mandi prices

async function getJson(url, what, headers = undefined) {
  let r;
  try { r = await fetcher(url, { signal: AbortSignal.timeout(15_000), ...(headers && { headers }) }); } catch { throw new HttpError(502, 'service_unavailable', `${what} is not answering right now`); }
  if (!r.ok) throw new HttpError(502, 'service_unavailable', `${what} answered ${r.status}`);
  return r.json();
}

export function farmAdvice(day) {
  const tips = [];
  if ((day.rainChance ?? 0) >= 60 || (day.rain ?? 0) >= 5) tips.push('Rain likely: do not spray or apply fertiliser; check field drainage.');
  if ((day.wind ?? 0) >= 20) tips.push('Windy: do not spray (it drifts).');
  if ((day.max ?? 0) >= 38) tips.push('Very hot: water in the early morning or evening; shade seedlings.');
  if ((day.min ?? 99) <= 8) tips.push('Cold night: protect the nursery and young plants from frost.');
  if (!tips.length) tips.push('Calm and dry: a good day for spraying and field work.');
  return tips;
}

// Open-Meteo first (7 days); when it refuses or is down, wttr.in (free, no key, 3 days). Render's
// free servers share outgoing addresses, so Open-Meteo answers 429 there at times (seen 2026-12-04).
export async function farmWeather(place) {
  const name = clip(place, 80);
  return cached(`farm:${name.toLowerCase()}`, 30 * 60_000, async () => {
    try {
      return await farmOpenMeteo(name);
    } catch (err) {
      if (err.code !== 'service_unavailable') throw err;
      try { return await farmWttr(name); } catch (second) { throw second.code === 'place_not_found' ? second : err; }
    }
  });
}

async function farmWttr(name) {
  const w = await getJson(`https://wttr.in/${encodeURIComponent(`${name},India`)}?format=j1`, 'The weather service');
  const area = w?.nearest_area?.[0];
  const value = (list) => list?.[0]?.value;
  if (!area || !Array.isArray(w.weather) || !w.weather.length || value(area.country) !== 'India') throw new HttpError(404, 'place_not_found', `No place called "${name}" was found in India`);
  const num = (v) => Number(v) || 0;
  const days = w.weather.map((d) => {
    const h = Array.isArray(d.hourly) ? d.hourly : [];
    const x = {
      day: d.date, max: num(d.maxtempC), min: num(d.mintempC),
      rain: Math.round(h.reduce((s, r) => s + num(r.precipMM), 0) * 10) / 10,
      rainChance: h.length ? Math.max(...h.map((r) => num(r.chanceofrain))) : null,
      wind: h.length ? Math.max(...h.map((r) => num(r.windspeedKmph))) : 0,
      humidity: h.length ? Math.round(h.reduce((s, r) => s + num(r.humidity), 0) / h.length) : null,
    };
    return { ...x, advice: farmAdvice(x) };
  });
  return { place: [value(area.areaName), value(area.region)].filter(Boolean).join(', '), days, source: { name: 'wttr.in', url: 'https://wttr.in/' } };
}

async function farmOpenMeteo(name) {
  {
    const geo = await getJson(`https://geocoding-api.open-meteo.com/v1/search?${new URLSearchParams({ name, count: '1', language: 'en', format: 'json', countryCode: 'IN' })}`, 'The weather service');
    const p = geo?.results?.[0];
    if (!p) throw new HttpError(404, 'place_not_found', `No place called "${name}" was found in India`);
    const f = await getJson(`https://api.open-meteo.com/v1/forecast?${new URLSearchParams({
      latitude: p.latitude, longitude: p.longitude, timezone: 'Asia/Kolkata', forecast_days: '7',
      daily: 'temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_speed_10m_max,relative_humidity_2m_mean',
    })}`, 'The weather service');
    const d = f.daily;
    const days = d.time.map((day, i) => {
      const x = { day, max: d.temperature_2m_max[i], min: d.temperature_2m_min[i], rain: d.precipitation_sum?.[i] ?? 0, rainChance: d.precipitation_probability_max?.[i] ?? null, wind: d.wind_speed_10m_max?.[i] ?? 0, humidity: d.relative_humidity_2m_mean?.[i] ?? null };
      return { ...x, advice: farmAdvice(x) };
    });
    return { place: [p.name, p.admin2, p.admin1].filter(Boolean).join(', '), days, source: { name: 'Open-Meteo', url: 'https://open-meteo.com/' } };
  }
}

const MANDI = 'https://api.data.gov.in/resource/9ef84268-d588-465a-a308-a864a43d0070';
export const mandiConfigured = () => Boolean(config.india.dataGovKey);

export async function mandiPrices({ state, district = '', commodity = '' }) {
  if (!mandiConfigured()) throw new HttpError(503, 'not_configured', 'Mandi prices are not set up on this server yet (they need a free data.gov.in key)');
  const params = new URLSearchParams({ format: 'json', limit: '100', 'filters[state.keyword]': state });
  if (district) params.set('filters[district]', district);
  if (commodity) params.set('filters[commodity]', commodity);
  return cached(`mandi:${state}:${district}:${commodity}`.toLowerCase(), 30 * 60_000, async () => {
    // Through the Mumbai relay (see config.india.mandiRelay) the key travels in a header, so it never
    // appears in the relay's request logs; called directly, data.gov.in wants it in the query.
    const relay = config.india.mandiRelay;
    const j = relay
      ? await getJson(`${relay}?${params}`, 'data.gov.in', { 'x-data-gov-key': config.india.dataGovKey })
      : await getJson(`${MANDI}?${new URLSearchParams({ 'api-key': config.india.dataGovKey, ...Object.fromEntries(params) })}`, 'data.gov.in');
    const toIso = (d) => { const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(d ?? ''); return m ? `${m[3]}-${m[2]}-${m[1]}` : d; };
    const prices = (j.records ?? []).map((r) => ({
      market: r.market, district: r.district, commodity: r.commodity, variety: r.variety, grade: r.grade, date: toIso(r.arrival_date),
      min: Number(r.min_price), max: Number(r.max_price), modal: Number(r.modal_price),
    })).filter((r) => Number.isFinite(r.modal)).sort((a, b) => String(b.date).localeCompare(String(a.date)) || a.market.localeCompare(b.market));
    return { prices, unit: '₹ per quintal', source: { name: 'data.gov.in (Agmarknet)', url: 'https://www.data.gov.in/' } };
  });
}

export async function removeIndiaData(userId) {
  const reminders = await IndiaReminder.find({ user: userId }).lean();
  for (const r of reminders) for (const n of r.daysBefore) await cancelJobs({ uniqueKey: `india:${r._id}:${n}` });
  await Promise.all([PhotoGuide.deleteMany({ user: userId }), OfficialLetter.deleteMany({ user: userId }), IndiaReminder.deleteMany({ user: userId })]);
}
