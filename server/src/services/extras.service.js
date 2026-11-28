// Small actions on a reply that use the fast model: translate it, or turn a plan it mentions into a
// calendar event (a Google Calendar "create event" link and an .ics file: no Google sign-in needed).
// Both answers are cached per message, so pressing the button again costs no AI request.
import { config } from '../config.js';
import { longDate } from '../dates.js';
import { HttpError } from '../errors.js';
import { getProvider } from '../ai/provider.js';
import { Message } from '../models/index.js';
import { loadChat } from './chat.service.js';
import { LANGUAGE_NAMES } from './prompt.service.js';
import { parseExtras } from './afterReply.service.js';
import { cacheKey, getCached, putCached } from './cache.service.js';

async function messageIn(user, chatId, messageId) {
  const chat = await loadChat(user, chatId);
  const message = await Message.findOne({ _id: messageId, conversation: chat._id }, { content: 1, role: 1, updatedAt: 1 }).lean();
  if (!message || !message.content?.trim()) throw new HttpError(404, 'message_not_found', 'That message does not exist');
  return message;
}

async function cachedAsk(parts, ask) {
  const key = cacheKey(parts);
  const hit = await getCached(key);
  if (hit) return hit.content;
  const result = await ask();
  if (!result.truncated) await putCached(key, { content: result.text, provider: result.provider, model: result.model });
  return result.text;
}

export async function translateMessage(user, chatId, messageId, language) {
  const target = LANGUAGE_NAMES[language];
  if (!target || language === 'auto') throw new HttpError(400, 'unknown_language', 'Pick one of the listed languages');
  const message = await messageIn(user, chatId, messageId);
  const text = await cachedAsk(['translate', String(message._id), String(message.updatedAt), language], () => getProvider().streamChat({
    user,
    fast: true,
    maxOutputTokens: 4000,
    system: 'You are a careful translator.',
    turns: [{
      role: 'user',
      text: `Translate the text below into ${target}. Keep the Markdown formatting, names, numbers and code exactly as they are. `
        + `Reply with the translation only.\n\n${message.content.slice(0, 12000)}`,
    }],
  }));
  return { language, text: text.trim() };
}

// ---------------------------------------------------------------------------------------------
// Calendar

const pad = (n) => String(n).padStart(2, '0');
const utcStamp = (d) => `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}00Z`;
const dayStamp = (s) => s.replaceAll('-', '');
const nextDay = (s) => {
  const d = new Date(`${s}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};
const DAY = /^\d{4}-\d{2}-\d{2}$/;
// Text in .ics files escapes backslash, semicolon and comma, and writes newlines as \n.
const icsText = (s) => String(s ?? '').replace(/[\\;,]/g, (c) => `\\${c}`).replace(/\r?\n/g, '\\n');
const short = (s, n) => String(s ?? '').trim().slice(0, n);

// Model output -> a checked event, or null when the reply has no clear plan in it.
export function cleanEvent(raw) {
  const e = raw?.event;
  if (!e || typeof e.title !== 'string' || !e.title.trim()) return null;
  const base = { title: short(e.title, 200), location: short(e.location, 200), details: short(e.details, 1000) };
  const startText = String(e.start ?? '');
  if (e.allDay === true || DAY.test(startText)) {
    const start = startText.slice(0, 10);
    if (!DAY.test(start) || Number.isNaN(new Date(start).getTime())) return null;
    const endText = String(e.end ?? '').slice(0, 10);
    const end = DAY.test(endText) && endText >= start ? endText : start;
    return { ...base, allDay: true, start, end };
  }
  const start = new Date(startText);
  if (!startText || Number.isNaN(start.getTime())) return null;
  let end = new Date(String(e.end ?? ''));
  if (Number.isNaN(end.getTime()) || end <= start) end = new Date(start.getTime() + 60 * 60 * 1000);
  return { ...base, allDay: false, start: start.toISOString(), end: end.toISOString() };
}

export function calendarLinks(event) {
  const dates = event.allDay
    ? `${dayStamp(event.start)}/${dayStamp(nextDay(event.end))}`
    : `${utcStamp(new Date(event.start))}/${utcStamp(new Date(event.end))}`;
  const params = new URLSearchParams({ action: 'TEMPLATE', text: event.title, dates });
  if (event.details) params.set('details', event.details);
  if (event.location) params.set('location', event.location);
  params.set('ctz', config.timeZone);
  const when = event.allDay
    ? [`DTSTART;VALUE=DATE:${dayStamp(event.start)}`, `DTEND;VALUE=DATE:${dayStamp(nextDay(event.end))}`]
    : [`DTSTART:${utcStamp(new Date(event.start))}`, `DTEND:${utcStamp(new Date(event.end))}`];
  const ics = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Lumen//EN', 'BEGIN:VEVENT',
    `UID:${Date.now()}-${Math.random().toString(36).slice(2)}@lumen`, `DTSTAMP:${utcStamp(new Date())}`, ...when,
    `SUMMARY:${icsText(event.title)}`,
    ...(event.location ? [`LOCATION:${icsText(event.location)}`] : []),
    ...(event.details ? [`DESCRIPTION:${icsText(event.details)}`] : []),
    'END:VEVENT', 'END:VCALENDAR', '',
  ].join('\r\n');
  return { googleUrl: `https://calendar.google.com/calendar/render?${params}`, ics };
}

export async function eventFromMessage(user, chatId, messageId) {
  const message = await messageIn(user, chatId, messageId);
  const now = new Date();
  const text = await cachedAsk(['calendar', String(message._id), String(message.updatedAt)], () => getProvider().streamChat({
    user,
    fast: true,
    maxOutputTokens: 600,
    system: 'You turn plans in text into calendar events. You answer with one JSON object and nothing else.',
    turns: [{
      role: 'user',
      text: `Today is ${longDate(now, config.timeZone)}; times are in ${config.timeZone} (UTC+05:30) unless the text says otherwise. `
        + 'If the text below describes one clear event or plan with a date, reply with {"event": {"title": "...", "start": "...", '
        + '"end": "...", "allDay": false, "location": "...", "details": "..."}} using ISO 8601 with the UTC offset for times '
        + '(e.g. 2026-12-05T18:00:00+05:30), or plain dates (YYYY-MM-DD) with "allDay": true when there is no time. '
        + 'If there is no clear dated event, reply with {"event": null}.\n\n'
        + message.content.slice(0, 6000),
    }],
  }));
  const event = cleanEvent(parseExtras(text));
  if (!event) return { event: null };
  return { event, ...calendarLinks(event) };
}

// Prompt coach ("✨ Improve"): rewrites a vague question into a clear one, without answering it.
export async function improvePrompt(user, text) {
  const improved = await cachedAsk(['improve', text], () => getProvider().streamChat({
    user,
    fast: true,
    maxOutputTokens: 800,
    system: 'You help people write clear questions for an AI assistant.',
    turns: [{
      role: 'user',
      text: 'Rewrite the message below so an AI assistant can answer it well: make it specific and clear, keep the '
        + 'person\'s intent and language, add context only if it is obvious, and do not answer it. Reply with the improved '
        + `message only.\n\nMessage:\n${text}`,
    }],
  }));
  return { improved: improved.trim().replace(/^["“]|["”]$/g, '').trim() };
}
