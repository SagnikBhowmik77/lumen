// Phase S: the studio. Live camera / screen / voice help, a lecture & meeting recorder, two-voice
// podcasts from a PDF or chat, video summaries with timestamps, and pictures (own key only).
// Each live session, recording, podcast and video uses one message of the daily limit (they call
// the AI, sometimes several times) and has its own small daily cap. Pictures use the person's own
// key, so they only have the picture cap.
import { config } from '../config.js';
import { nextMidnight } from '../dates.js';
import { HttpError } from '../errors.js';
import { getProvider } from '../ai/provider.js';
import * as gm from '../ai/geminiMedia.js';
import { Conversation, GeneratedImage, LiveSession, Message, Podcast, Recording, Upload, VideoSummary } from '../models/index.js';
import { firstJson } from './trust.service.js';
import { track } from './background.js';
import { notify } from './notification.service.js';
import { reserveMessage, recordReply, releaseMessage } from './usage.service.js';
import { readImage, signedUrl } from './upload.service.js';
import { imageType } from './fileText.js';
import { sourceText } from './learning.service.js';
import { ownKeyFor } from './aiKey.service.js';

const DAY_MS = 86_400_000;
const LANG = { en: 'English', bn: 'Bengali (বাংলা)', hi: 'Hindi (हिन्दी)' };
const clip = (t, n) => { const s = String(t ?? '').trim(); return s.length > n ? `${s.slice(0, n - 10)}…` : s; };
const studio = () => config.ai.media;
const dayStart = () => new Date(nextMidnight(new Date(), config.timeZone).getTime() - DAY_MS);
const mmss = (s) => `${Math.floor(s / 3600) ? `${Math.floor(s / 3600)}:` : ''}${String(Math.floor((s % 3600) / 60)).padStart(Math.floor(s / 3600) ? 2 : 1, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const toSeconds = (v) => {
  if (typeof v === 'number' && Number.isFinite(v)) return Math.max(0, Math.round(v));
  const parts = String(v ?? '').replace(/[[\]]/g, '').trim().split(':').map(Number);
  if (!parts.length || parts.some((n) => !Number.isFinite(n))) return 0;
  return parts.reduce((acc, n) => acc * 60 + n, 0);
};

async function checkDaily(Model, user, what) {
  const cap = studio().perDay[what];
  if (await Model.countDocuments({ user: user._id, createdAt: { $gte: dayStart() } }) >= cap) {
    throw new HttpError(429, 'studio_limit', `You can make ${cap} of these a day. More tomorrow.`);
  }
}

// A finished studio item kept as a normal chat (so follow-up questions work there).
async function chatFrom(user, title, question, answer) {
  const chat = await Conversation.create({ owner: user._id, title: clip(title, 80), titleSource: 'user', lastMessageAt: new Date() });
  const q = await Message.create({ conversation: chat._id, role: 'user', author: user._id, content: clip(question, 7900) });
  const a = await Message.create({ conversation: chat._id, parent: q._id, role: 'assistant', status: 'complete', content: clip(answer, 60_000) });
  await Conversation.updateOne({ _id: chat._id }, { $set: { activeLeaf: a._id }, $inc: { messageCount: 2 } });
  return chat._id;
}

// Runs the AI part in the background; one message of the daily limit, given back if it fails.
async function inBackground(user, label, work, onFail) {
  const { day } = await reserveMessage(user);
  track((async () => {
    try {
      const usage = await work();
      await recordReply(user, day, usage ?? {});
    } catch (err) {
      await releaseMessage(user, day, { failed: true });
      await onFail(clip(err.message, 280));
    }
  })(), label);
}

export async function studioStatus(user) {
  const since = dayStart();
  const count = (M) => M.countDocuments({ user: user._id, createdAt: { $gte: since } });
  const [live, recordings, podcasts, videos, images] = await Promise.all([LiveSession, Recording, Podcast, VideoSummary, GeneratedImage].map(count));
  const gemini = studio().imagesOnSharedKey || Boolean(await ownKeyFor(user));
  return {
    usedToday: { live, recordings, podcasts, videos, images },
    perDay: studio().perDay,
    liveMinutes: studio().liveMinutes,
    imagesAvailable: gemini || gm.freeImagesOn(),
    // 'gemini' makes and edits; 'free' (Pollinations, no key) only makes new pictures.
    imagesSource: gemini ? 'gemini' : gm.freeImagesOn() ? 'free' : null,
    limits: { recordingMb: Math.round(studio().maxRecordingBytes / 1048576), videoMb: Math.round(studio().maxVideoBytes / 1048576) },
  };
}

// ---------------------------------------------------------------------------------------------
// Live camera / screen / voice

export const VOICES = ['Kore', 'Puck', 'Aoede', 'Charon', 'Fenrir', 'Leda', 'Orus', 'Zephyr'];

function liveInstructions(user, { mode, language }) {
  const bot = user.settings?.botName || 'Lumen';
  const what = {
    camera: 'They are showing you their phone or laptop camera. Help with what they point it at (homework, a device, a label, a plant, a form). Describe only what you can actually see; if it is blurry or out of frame, ask them to move it.',
    screen: 'They are sharing their screen. Help with what is on it (an error, a form, a spreadsheet, settings). Refer to things by what you can see on screen; if you cannot read something, ask them to zoom in.',
    voice: 'This is a voice conversation.',
  }[mode];
  return `You are ${bot}, ${user.name.split(' ')[0]}'s friendly AI helper, in a live spoken conversation. ${what} Speak in ${LANG[language] ?? 'English'} unless they switch language. Keep each answer short and natural to hear (two or three sentences), and stop when they start talking. Never pretend to see or hear something you did not. For medical, legal or money decisions, give general help and suggest a professional.`;
}

export async function startLive(user, { mode, language, voice }) {
  await checkDaily(LiveSession, user, 'live');
  if (await LiveSession.exists({ user: user._id, endedAt: null, startedAt: { $gte: new Date(Date.now() - studio().liveMinutes * 60_000) } })) {
    throw new HttpError(409, 'live_busy', 'A live session is already open. End it first.');
  }
  const { day } = await reserveMessage(user);
  try {
    const t = await gm.liveToken(user, { system: liveInstructions(user, { mode, language }), voice, minutes: studio().liveMinutes });
    const s = await LiveSession.create({ user: user._id, mode, language, model: t.model });
    await recordReply(user, day, {});
    return { id: String(s._id), token: t.token, model: t.model, expiresAt: t.expiresAt, minutes: studio().liveMinutes };
  } catch (err) {
    await releaseMessage(user, day, { failed: true });
    throw err;
  }
}

// Ends a session; the spoken transcript is kept (and saved as a chat if asked).
export async function finishLive(user, id, { transcript = [], save = false }) {
  const s = await LiveSession.findOne({ _id: id, user: user._id });
  if (!s) throw new HttpError(404, 'live_not_found', 'That live session does not exist');
  const lines = transcript.map((l) => ({ role: l.role, text: clip(l.text, 3990) })).filter((l) => l.text).slice(0, 400);
  s.endedAt ??= new Date();
  if (lines.length) s.transcript = lines;
  if (save && lines.length && !s.chat) {
    const when = new Intl.DateTimeFormat('en-IN', { timeZone: config.timeZone, day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(s.startedAt);
    const icon = { camera: '📷', screen: '🖥', voice: '🎙' }[s.mode];
    const text = lines.map((l) => `**${l.role === 'user' ? 'You' : user.settings?.botName || 'Lumen'}:** ${l.text}`).join('\n\n');
    s.chat = await chatFrom(user, `${icon} Live · ${when}`, `Live ${s.mode} session, ${when}`, `Transcript of the live ${s.mode} session:\n\n${text}`);
  }
  await s.save();
  return serializeLive(s);
}

const serializeLive = (s) => ({
  id: String(s._id), mode: s.mode, language: s.language, startedAt: s.startedAt, endedAt: s.endedAt,
  minutes: s.endedAt ? Math.max(1, Math.round((s.endedAt - s.startedAt) / 60_000)) : null, lines: s.transcript.length, chatId: s.chat ? String(s.chat) : null,
});
export async function listLive(user) {
  return (await LiveSession.find({ user: user._id }).sort({ createdAt: -1 }).limit(20)).map(serializeLive);
}

// ---------------------------------------------------------------------------------------------
// Recorder: lecture / meeting → transcript, summary, action items (the audio is not kept)

const AUDIO = /^(audio\/(webm|ogg|mpeg|mp3|mp4|m4a|x-m4a|aac|wav|x-wav|flac)|video\/webm)$/;
const serializeRecording = (r, full = false) => ({
  id: String(r._id), title: r.title, kind: r.kind, seconds: r.seconds, status: r.status, error: r.error,
  summary: r.summary, actionItems: r.actionItems, chatId: r.chat ? String(r.chat) : null, createdAt: r.createdAt,
  ...(full ? { transcript: r.transcript } : { transcriptChars: r.transcript.length }),
});

export async function createRecording(user, { file, title, kind, seconds }) {
  if (!file?.buffer?.length) throw new HttpError(400, 'no_audio', 'Send the recording in the form field "file"');
  const mime = String(file.mimetype ?? '').split(';')[0].toLowerCase();
  if (!AUDIO.test(mime)) throw new HttpError(415, 'not_audio', 'Send an audio recording (webm, ogg, mp3, m4a or wav)');
  if (file.size > studio().maxRecordingBytes) throw new HttpError(413, 'too_large', `Recordings can be at most ${Math.round(studio().maxRecordingBytes / 1048576)} MB`);
  await checkDaily(Recording, user, 'recordings');
  const r = await Recording.create({ user: user._id, title: clip(title || `${kind === 'meeting' ? 'Meeting' : 'Lecture'} ${new Date().toLocaleDateString('en-IN', { timeZone: config.timeZone })}`, 118), kind, seconds });
  await inBackground(user, 'Recording', async () => {
    const t = await gm.transcribe(user, { buffer: file.buffer, mime, name: r.title });
    if (!t.text || /^NO_SPEECH\b/.test(t.text)) throw new HttpError(422, 'no_speech', 'No speech was heard in the recording');
    // Seen live: the transcription model writes plain text (no times), and a summary asked for
    // [mm:ss] then made times up. Times only when the transcript really has them.
    const timed = /\[\d{1,2}:\d{2}(?::\d{2})?\]/.test(t.text);
    const ai = await getProvider().streamChat({
      user, fast: true, maxOutputTokens: 2500,
      system: 'You write clear notes from a transcript. Reply with one JSON object only.',
      turns: [{ role: 'user', text: `This is a transcript of a ${kind}. Write, in the transcript's main language:\n{"summary": "a 1-line gist, then 4-10 short bullet points of the key points${timed ? ', each with the [mm:ss] time from the transcript where it is said' : ''} (Markdown)", "actionItems": [{"text": "what to do", "who": "person if said, else ''", "when": "deadline if said, else ''"}]}\nOnly include action items that are actually said (homework, tasks, follow-ups). Do not invent any.${timed ? '' : ' Do not add any times: the transcript has none.'}\n\nTRANSCRIPT:\n${t.text.slice(0, 120_000)}` }],
    });
    const j = firstJson(ai.text) ?? {};
    await Recording.updateOne({ _id: r._id }, { $set: {
      status: 'done', transcript: t.text.slice(0, 399_000), summary: clip(String(j.summary ?? '').replace(/^\s*markdown:\s*/i, ''), 19_000),
      actionItems: (Array.isArray(j.actionItems) ? j.actionItems : []).filter((a) => a?.text).slice(0, 40).map((a) => ({ text: clip(a.text, 390), who: clip(a.who, 78), when: clip(a.when, 78) })),
    } });
    await notify(user, { kind: 'studio', title: `🎙 ${clip(r.title, 80)} is ready`, body: 'Transcript, summary and action items', url: `/studio?tab=recorder&open=${r._id}` });
    return { input: t.usage.input + (ai.usage?.input ?? 0), output: t.usage.output + (ai.usage?.output ?? 0) };
  }, (msg) => Recording.updateOne({ _id: r._id }, { $set: { status: 'failed', error: msg } }));
  return serializeRecording(r);
}

async function ownRecording(user, id) {
  const r = await Recording.findOne({ _id: id, user: user._id });
  if (!r) throw new HttpError(404, 'recording_not_found', 'That recording does not exist');
  return r;
}
export async function listRecordings(user) {
  return (await Recording.find({ user: user._id }).sort({ createdAt: -1 }).limit(50)).map((r) => serializeRecording(r));
}
export async function getRecording(user, id) { return serializeRecording(await ownRecording(user, id), true); }
export async function deleteRecording(user, id) { await (await ownRecording(user, id)).deleteOne(); }
export async function recordingToChat(user, id) {
  const r = await ownRecording(user, id);
  if (r.status !== 'done') throw new HttpError(409, 'not_ready', 'The recording is not ready yet');
  if (!r.chat) {
    const items = r.actionItems.map((a) => `- [ ] ${a.text}${a.who ? ` (${a.who}` : ''}${a.when ? `${a.who ? ', ' : ' ('}${a.when}` : ''}${a.who || a.when ? ')' : ''}`).join('\n');
    r.chat = await chatFrom(user, `🎙 ${r.title}`, `Notes from my ${r.kind}: ${r.title}`,
      `## Summary\n${r.summary}\n\n${items ? `## Action items\n${items}\n\n` : ''}## Transcript\n${r.transcript.slice(0, 45_000)}`);
    await r.save();
  }
  return { chatId: String(r.chat) };
}

// ---------------------------------------------------------------------------------------------
// Podcast: a PDF, chat or text → a two-host conversation, spoken in two voices

const HOSTS = [{ name: 'Riya', voice: 'Kore' }, { name: 'Arjun', voice: 'Puck' }];
const serializePodcast = (p) => ({
  id: String(p._id), title: p.title, language: p.language, source: { kind: p.source.kind, name: p.source.name }, hosts: p.hosts,
  status: p.status, error: p.error, seconds: p.seconds, script: p.script, audioUrl: p.audio ? signedUrl(p.audio) : null, createdAt: p.createdAt,
});

export async function createPodcast(user, { documentId, chatId, text, language, minutes }) {
  await checkDaily(Podcast, user, 'podcasts');
  const { text: material, source } = await sourceText(user, { documentId, chatId, text, name: 'Pasted text' });
  const p = await Podcast.create({
    user: user._id, title: clip(source.name || 'Podcast', 118), language, hosts: HOSTS,
    source: { kind: source.kind === 'manual' ? 'text' : source.kind, id: source.document ?? source.chat ?? null, name: clip(source.name, 118) },
  });
  const words = Math.round(minutes * 140);
  await inBackground(user, 'Podcast', async () => {
    const ai = await getProvider().streamChat({
      user, maxOutputTokens: 6000,
      system: 'You write lively, accurate two-host educational podcast scripts. Reply with one JSON object only.',
      turns: [{ role: 'user', text: `Write a podcast episode about the material below, as a conversation between ${HOSTS[0].name} (curious, asks questions) and ${HOSTS[1].name} (explains clearly), in ${LANG[language]}. About ${words} words in all, 12 to 40 turns, each turn at most 3 sentences. Open with a one-line welcome, explain the main ideas with simple examples, and end with a 3-point recap. Use only facts from the material; if it is thin, keep it short.\nReply as {"title": "episode title", "lines": [{"speaker": "${HOSTS[0].name}" | "${HOSTS[1].name}", "text": "..."}]}\n\nMATERIAL:\n${material}` }],
    });
    const j = firstJson(ai.text);
    const names = HOSTS.map((h) => h.name);
    const lines = (Array.isArray(j?.lines) ? j.lines : []).filter((l) => names.includes(l?.speaker) && String(l.text ?? '').trim())
      .slice(0, 40).map((l) => ({ speaker: l.speaker, text: clip(l.text, 600) }));
    if (lines.length < 4) throw new HttpError(502, 'ai_unreadable', 'The AI did not write a usable script. Try again.');
    await Podcast.updateOne({ _id: p._id }, { $set: { status: 'speaking', script: lines, title: clip(j.title || p.title, 118) } });
    const voices = Object.fromEntries(HOSTS.map((h) => [h.name, h.voice]));
    const audio = await gm.speak(user, { lines, voices });
    if (audio.wav.length > studio().maxPodcastBytes) throw new HttpError(413, 'too_long', 'The episode came out too long to keep. Try a shorter one.');
    const up = await Upload.create({ owner: user._id, name: `${clip(j.title || p.title, 100)}.wav`, mime: 'audio/wav', purpose: 'podcast', size: audio.wav.length, data: audio.wav });
    await Podcast.updateOne({ _id: p._id }, { $set: { status: 'done', audio: up._id, seconds: audio.seconds } });
    await notify(user, { kind: 'studio', title: '🎧 Your podcast is ready', body: clip(j.title || p.title, 200), url: `/studio?tab=podcast&open=${p._id}` });
    return { input: (ai.usage?.input ?? 0) + audio.usage.input, output: (ai.usage?.output ?? 0) + audio.usage.output };
  }, (msg) => Podcast.updateOne({ _id: p._id }, { $set: { status: 'failed', error: msg } }));
  return serializePodcast(p);
}

async function ownPodcast(user, id) {
  const p = await Podcast.findOne({ _id: id, user: user._id });
  if (!p) throw new HttpError(404, 'podcast_not_found', 'That podcast does not exist');
  return p;
}
export async function listPodcasts(user) {
  return (await Podcast.find({ user: user._id }).sort({ createdAt: -1 }).limit(30)).map(serializePodcast);
}
export async function getPodcast(user, id) { return serializePodcast(await ownPodcast(user, id)); }
export async function deletePodcast(user, id) {
  const p = await ownPodcast(user, id);
  if (p.audio) await Upload.deleteOne({ _id: p.audio, owner: user._id });
  await p.deleteOne();
}

// ---------------------------------------------------------------------------------------------
// Video summary: a YouTube link or an uploaded video → summary + chapters with timestamps

const YT = /^https?:\/\/(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?(?:[^#]*&)?v=|shorts\/|live\/)|youtu\.be\/)([\w-]{11})/i;
export const youtubeId = (url) => YT.exec(String(url ?? '').trim())?.[1] ?? null;
const VIDEO = /^video\/(mp4|webm|quicktime|x-matroska|mpeg|3gpp|x-msvideo)$/;
const serializeVideo = (v) => ({
  id: String(v._id), title: v.title, source: v.source, language: v.language, status: v.status, error: v.error,
  summary: v.summary, chapters: v.chapters, chatId: v.chat ? String(v.chat) : null, createdAt: v.createdAt,
});

export async function createVideoSummary(user, { url, file, language }) {
  let source;
  if (url) {
    const id = youtubeId(url);
    if (!id) throw new HttpError(400, 'bad_video_link', 'Paste a YouTube link (youtube.com/watch?v=…, youtu.be/…, or a Shorts link)');
    source = { kind: 'youtube', url: `https://www.youtube.com/watch?v=${id}`, name: '' };
  } else {
    const mime = String(file?.mimetype ?? '').split(';')[0].toLowerCase();
    if (!file?.buffer?.length || !VIDEO.test(mime)) throw new HttpError(415, 'not_video', 'Send a video file (mp4, webm or mov) or a YouTube link');
    if (file.size > studio().maxVideoBytes) throw new HttpError(413, 'too_large', `Videos can be at most ${Math.round(studio().maxVideoBytes / 1048576)} MB`);
    source = { kind: 'file', url: '', name: clip(file.originalname || 'video', 118) };
  }
  await checkDaily(VideoSummary, user, 'videos');
  const v = await VideoSummary.create({ user: user._id, title: source.name || 'YouTube video', source, language });
  await inBackground(user, 'Video summary', async () => {
    const r = await gm.watchVideo(user, {
      youtubeUrl: source.kind === 'youtube' ? source.url : null, buffer: file?.buffer, mime: file && String(file.mimetype).split(';')[0], name: source.name,
      prompt: `Watch this video and write, in ${LANG[language] ?? 'English'}, one JSON object only:\n{"title": "the video's title or a short descriptive one", "summary": "a 1-2 line gist, then 4-8 bullet points of what it covers (Markdown)", "chapters": [{"at": "mm:ss or h:mm:ss where this part starts", "title": "short chapter title", "note": "one line on what is said or shown"}]}\nUse 3-12 chapters in time order, with real times from the video. Do not invent anything that is not in the video.`,
    });
    const j = firstJson(r.text);
    if (!j?.summary) throw new HttpError(502, 'ai_unreadable', 'The AI did not return a readable summary. Try again.');
    const chapters = (Array.isArray(j.chapters) ? j.chapters : []).filter((c) => c?.title).slice(0, 20)
      .map((c) => ({ at: toSeconds(c.at), title: clip(c.title, 190), note: clip(c.note, 590) })).sort((a, b) => a.at - b.at);
    await VideoSummary.updateOne({ _id: v._id }, { $set: { status: 'done', title: clip(j.title || v.title, 158), summary: clip(String(j.summary).replace(/^\s*markdown:\s*/i, ''), 19_000), chapters } });
    await notify(user, { kind: 'studio', title: '🎬 Video summary ready', body: clip(j.title || v.title, 200), url: `/studio?tab=video&open=${v._id}` });
    return r.usage;
  }, (msg) => VideoSummary.updateOne({ _id: v._id }, { $set: { status: 'failed', error: msg } }));
  return serializeVideo(v);
}

async function ownVideo(user, id) {
  const v = await VideoSummary.findOne({ _id: id, user: user._id });
  if (!v) throw new HttpError(404, 'video_not_found', 'That video summary does not exist');
  return v;
}
export async function listVideos(user) {
  return (await VideoSummary.find({ user: user._id }).sort({ createdAt: -1 }).limit(30)).map(serializeVideo);
}
export async function getVideo(user, id) { return serializeVideo(await ownVideo(user, id)); }
export async function deleteVideo(user, id) { await (await ownVideo(user, id)).deleteOne(); }
export async function videoToChat(user, id) {
  const v = await ownVideo(user, id);
  if (v.status !== 'done') throw new HttpError(409, 'not_ready', 'The summary is not ready yet');
  if (!v.chat) {
    const link = (s) => (v.source.kind === 'youtube' ? `[${mmss(s)}](${v.source.url}&t=${s}s)` : mmss(s));
    const chapters = v.chapters.map((c) => `- ${link(c.at)} **${c.title}**${c.note ? ` — ${c.note}` : ''}`).join('\n');
    v.chat = await chatFrom(user, `🎬 ${v.title}`, `Summarise this video: ${v.source.url || v.source.name}`, `${v.summary}${chapters ? `\n\n## Chapters\n${chapters}` : ''}`);
    await v.save();
  }
  return { chatId: String(v.chat) };
}

// ---------------------------------------------------------------------------------------------
// Pictures: make or edit with an own Gemini key (or IMAGES_ON_SHARED_KEY); without one, make new
// pictures through Pollinations (free, no key)

const serializeImage = (g) => ({ id: String(g._id), prompt: g.prompt, note: g.note, url: signedUrl(g.upload), uploadId: String(g.upload), edited: g.edited.map(String), createdAt: g.createdAt });

export async function makePicture(user, { prompt, editIds = [], aspect = 'square' }) {
  await checkDaily(GeneratedImage, user, 'images');
  const sources = await Upload.find({ _id: { $in: editIds }, owner: user._id, mime: /^image\// }, { _id: 1 }).lean();
  if (sources.length !== new Set(editIds.map(String)).size) throw new HttpError(404, 'image_not_found', 'One of the pictures to edit is missing');
  const images = await Promise.all(sources.map((s) => readImage(s._id)));
  const r = await gm.makeImage(user, { prompt, images, aspect });
  const mime = imageType(r.data) ?? r.mime;
  if (!/^image\/(png|jpeg|webp|gif)$/.test(mime)) throw new HttpError(502, 'ai_failed', 'The picture came back in a format Lumen cannot keep');
  const up = await Upload.create({ owner: user._id, name: `${clip(prompt, 60).replace(/[\\/\r\n\t]/g, ' ')}.${mime.split('/')[1]}`, mime, purpose: 'generated', size: r.data.length, data: r.data });
  const g = await GeneratedImage.create({ user: user._id, prompt, edited: sources.map((s) => s._id), upload: up._id, model: r.model, note: clip(r.note, 990) });
  return serializeImage(g);
}
export async function listPictures(user) {
  return (await GeneratedImage.find({ user: user._id }).sort({ createdAt: -1 }).limit(60)).map(serializeImage);
}
export async function deletePicture(user, id) {
  const g = await GeneratedImage.findOne({ _id: id, user: user._id });
  if (!g) throw new HttpError(404, 'picture_not_found', 'That picture does not exist');
  // Kept if it was already sent in a chat.
  await Upload.deleteOne({ _id: g.upload, owner: user._id, conversation: null });
  await g.deleteOne();
}

export async function removeStudioData(userId) {
  await Promise.all([
    Recording.deleteMany({ user: userId }), Podcast.deleteMany({ user: userId }), VideoSummary.deleteMany({ user: userId }),
    LiveSession.deleteMany({ user: userId }), GeneratedImage.deleteMany({ user: userId }),
    Upload.deleteMany({ owner: userId, purpose: { $in: ['podcast', 'generated'] } }),
  ]);
}
