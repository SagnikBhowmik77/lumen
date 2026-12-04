// Phase S: Gemini for sound, pictures and video (generateContent, the Files API and Live tokens).
// Checked live on the free key 2026-11-26:
//   speech   gemini-3.8-flash-lite-tts / 3.8-flash-tts: two voices need speechMetadata.speaker on
//            each text part; answers audio/wav. gemini-2.5-flash-preview-tts takes "Name: line" text
//            and answers raw 24 kHz PCM.
//   listen   gemini-3.5-transcribe: Bengali transcribed exactly.
//   video    YouTube links as fileData; uploaded files through the Files API (ACTIVE when ready).
//   live     gemini-3.8-live; the browser gets a one-use token locked to the model and settings
//            (v1alpha auth_tokens, bidiGenerateContentSetup), never the key.
//   images   gemini-3.1-flash-image and the others: "limit: 0" on the free tier, so pictures are
//            made only with a person's own key (unless the server's key is a paid one).
import { config } from '../config.js';
import { HttpError } from '../errors.js';
import { AiError } from './errors.js';
import { httpError } from './gemini.js';
import { ownKeyFor } from '../services/aiKey.service.js';
import { isExhausted, noteExhausted, noteRequest } from '../services/quota.service.js';

let fetcher = (...a) => fetch(...a);
// Tests: a fake Google.
export function __setMediaFetch(fn) { fetcher = fn ?? ((...a) => fetch(...a)); }

const media = () => config.ai.media;
const base = () => config.ai.gemini.baseUrl;
const SWITCH = ['ai_unavailable', 'ai_rate_limited', 'ai_quota_exhausted', 'ai_model_unavailable', 'ai_timeout'];
const INLINE_MAX = 14 * 1024 * 1024;

// Whose key: the person's own if they added one, else the app's (counted in the shared quota).
export async function keyFor(user, { ownOnly = false } = {}) {
  const own = user ? await ownKeyFor(user) : null;
  if (own) return { apiKey: own, shared: false };
  if (ownOnly) throw new HttpError(403, 'needs_own_key', 'Making pictures is not in Google\'s free tier. Add your own Gemini key (Settings → AI key, with billing on in Google AI Studio) to use it.');
  if (!config.ai.gemini.apiKey) throw new AiError('ai_not_configured');
  return { apiKey: config.ai.gemini.apiKey, shared: true };
}

// One generateContent request, trying each model in turn while they are busy or out of quota.
// body: an object, or (model) => object when models need different shapes.
// When every model that was tried answered "busy / not responding" (Google's 500/503, or a dropped
// connection), that is usually a passing overload: wait a little and go round once more. Seen live
// 2026-12-05 on a 1-hour YouTube video that worked when tried again. Quota, timeouts and refusals
// are not retried (a timeout has already waited minutes).
export async function generate(models, body, opts) {
  try {
    return await generatePass(models, body, opts);
  } catch (err) {
    if (!err.passing) throw err;
    console.warn(`AI busy on every model (${err.code}); trying once more in ${media().retryMs} ms`);
    await new Promise((r) => { setTimeout(r, media().retryMs); });
    return generatePass(models, body, opts);
  }
}

async function generatePass(models, body, { key, timeoutMs = 120_000 }) {
  let first = null;
  let allBusy = true;
  const failed = (err) => { first ??= err; if (err.code !== 'ai_unavailable') allBusy = false; };
  for (const model of models) {
    if (key.shared && await isExhausted(model)) { allBusy = false; continue; }
    let res;
    try {
      res = await fetcher(`${base()}/v1beta/models/${model}:generateContent`, {
        method: 'POST', headers: { 'x-goog-api-key': key.apiKey, 'content-type': 'application/json' },
        body: JSON.stringify(typeof body === 'function' ? body(model) : body), signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      failed(new AiError(err.name === 'TimeoutError' ? 'ai_timeout' : 'ai_unavailable', { detail: err.message }));
      continue;
    }
    if (key.shared) await noteRequest(model);
    if (!res.ok) {
      const err = await httpError(res, model);
      if (err.code === 'ai_quota_exhausted' && key.shared) await noteExhausted(model);
      failed(err);
      if (SWITCH.includes(err.code)) { console.warn(`AI ${err.code} on ${model}; trying the next model`); continue; }
      throw err;
    }
    const j = await res.json();
    const cand = j.candidates?.[0];
    if (!cand?.content?.parts?.length) {
      if (j.promptFeedback?.blockReason || /SAFETY|PROHIBITED|BLOCK/.test(cand?.finishReason ?? '')) throw new AiError('ai_blocked');
      failed(new AiError('ai_empty'));
      continue;
    }
    return { parts: cand.content.parts, model, usage: { input: j.usageMetadata?.promptTokenCount ?? 0, output: j.usageMetadata?.candidatesTokenCount ?? 0 } };
  }
  if (!first) throw new AiError('ai_quota_exhausted', { detail: 'every model has used up its daily quota' });
  if (allBusy) first.passing = true;
  throw first;
}
const textOf = (parts) => parts.map((p) => (p.thought ? '' : p.text ?? '')).join('').trim();

// ---------------------------------------------------------------------------------------------
// Files API (big recordings, uploaded videos). Deleted again after use; Google also drops them
// after 48 hours.

export async function uploadFile(key, buffer, mime, name = 'upload') {
  const start = await fetcher(`${base()}/upload/v1beta/files`, {
    method: 'POST',
    headers: {
      'x-goog-api-key': key.apiKey, 'content-type': 'application/json', 'X-Goog-Upload-Protocol': 'resumable', 'X-Goog-Upload-Command': 'start',
      'X-Goog-Upload-Header-Content-Length': String(buffer.length), 'X-Goog-Upload-Header-Content-Type': mime,
    },
    body: JSON.stringify({ file: { display_name: name.slice(0, 100) } }),
  });
  const url = start.headers.get('x-goog-upload-url');
  if (!start.ok || !url) throw await httpError(start, 'files');
  const up = await fetcher(url, { method: 'POST', headers: { 'Content-Length': String(buffer.length), 'X-Goog-Upload-Offset': '0', 'X-Goog-Upload-Command': 'upload, finalize' }, body: buffer });
  if (!up.ok) throw await httpError(up, 'files');
  let file = (await up.json()).file;
  // Videos are processed first: wait until ACTIVE (up to 3 minutes).
  for (let i = 0; file?.state === 'PROCESSING' && i < 90; i++) {
    await new Promise((r) => { setTimeout(r, media().filePollMs); });
    const r = await fetcher(`${base()}/v1beta/${file.name}`, { headers: { 'x-goog-api-key': key.apiKey } });
    file = await r.json();
  }
  if (file?.state !== 'ACTIVE') {
    await deleteFile(key, file?.name);
    throw new HttpError(422, 'file_not_ready', 'Google could not read that file');
  }
  return { name: file.name, uri: file.uri, mimeType: file.mimeType };
}

export async function deleteFile(key, name) {
  if (!name) return;
  await fetcher(`${base()}/v1beta/${name}`, { method: 'DELETE', headers: { 'x-goog-api-key': key.apiKey } }).catch(() => {});
}

// A part for the model: inline when small, otherwise uploaded (returns the file to delete later).
async function filePart(key, buffer, mime, name) {
  if (buffer.length <= INLINE_MAX) return { part: { inlineData: { mimeType: mime, data: buffer.toString('base64') } }, file: null };
  const file = await uploadFile(key, buffer, mime, name);
  return { part: { fileData: { fileUri: file.uri, mimeType: file.mimeType } }, file };
}

// ---------------------------------------------------------------------------------------------
// Listening: a recording → a transcript with [mm:ss] times and speakers.

export async function transcribe(user, { buffer, mime, name }) {
  const key = await keyFor(user);
  const { part, file } = await filePart(key, buffer, mime, name);
  try {
    const r = await generate(media().transcribe, { contents: [{ parts: [part, { text:
      'Transcribe this recording word for word in its own language(s); do not translate. Start each new speaker turn or paragraph on a new line as "[mm:ss] Speaker N: text" (use a name instead of Speaker N if one is said). If nothing is said, answer exactly NO_SPEECH.' }] }] },
    { key, timeoutMs: 300_000 });
    return { text: textOf(r.parts), model: r.model, usage: r.usage };
  } finally { await deleteFile(key, file?.name); }
}

// ---------------------------------------------------------------------------------------------
// Speaking: lines of a two-person script → one WAV (24 kHz mono 16-bit).

export function wavFrom(pcm, rate = 24000) {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVE', 8); h.write('fmt ', 12);
  h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

// audio/wav (find the data chunk) or audio/L16;rate=N (raw) → { pcm, rate }.
export function pcmOf({ mimeType, data }) {
  const buf = Buffer.from(data, 'base64');
  if (/wav/i.test(mimeType) && buf.toString('ascii', 0, 4) === 'RIFF') {
    const rate = buf.readUInt32LE(24);
    for (let at = 12; at + 8 <= buf.length;) {
      const id = buf.toString('ascii', at, at + 4);
      const size = buf.readUInt32LE(at + 4);
      if (id === 'data') return { pcm: buf.subarray(at + 8, Math.min(buf.length, at + 8 + size)), rate };
      at += 8 + size + (size % 2);
    }
    throw new AiError('ai_failed', { detail: 'no data chunk in the WAV' });
  }
  return { pcm: buf, rate: Number(/rate=(\d+)/.exec(mimeType)?.[1]) || 24000 };
}

export async function speak(user, { lines, voices }) {
  const key = await keyFor(user);
  const speakers = [...new Set(lines.map((l) => l.speaker))].slice(0, 2);
  const multi = { multiSpeakerVoiceConfig: { speakerVoiceConfigs: speakers.map((s) => ({ speaker: s, voiceConfig: { prebuiltVoiceConfig: { voiceName: voices[s] } } })) } };
  const pieces = [];
  let rate = 24000;
  let model = null;
  const usage = { input: 0, output: 0 };
  for (let i = 0; i < lines.length; i += media().ttsLinesPerRequest) {
    const group = lines.slice(i, i + media().ttsLinesPerRequest);
    const r = await generate(media().tts, (m) => ({
      contents: [{ parts: /^gemini-2\./.test(m)
        ? [{ text: `TTS the following conversation between ${speakers.join(' and ')}:\n${group.map((l) => `${l.speaker}: ${l.text}`).join('\n')}` }]
        : group.map((l) => ({ text: l.text, speechMetadata: { speaker: l.speaker } })) }],
      generationConfig: { responseModalities: ['AUDIO'], speechConfig: multi },
    }), { key, timeoutMs: 180_000 });
    const audio = r.parts.find((p) => p.inlineData)?.inlineData;
    if (!audio) throw new AiError('ai_empty');
    const { pcm, rate: got } = pcmOf(audio);
    rate = got;
    model = r.model;
    usage.input += r.usage.input; usage.output += r.usage.output;
    pieces.push(pcm, Buffer.alloc(Math.round(rate * 0.35) * 2)); // a short pause between parts
  }
  const pcm = Buffer.concat(pieces);
  return { wav: wavFrom(pcm, rate), seconds: Math.round(pcm.length / 2 / rate), model, usage };
}

// ---------------------------------------------------------------------------------------------
// Video: a YouTube link or an uploaded file → the model's text (JSON asked for by the caller).

export async function watchVideo(user, { youtubeUrl, buffer, mime, name, prompt }) {
  const key = await keyFor(user);
  let file = null;
  try {
    let part;
    if (youtubeUrl) part = { fileData: { fileUri: youtubeUrl } };
    else { file = await uploadFile(key, buffer, mime, name); part = { fileData: { fileUri: file.uri, mimeType: file.mimeType } }; }
    const r = await generate(media().video, { contents: [{ parts: [part, { text: prompt }] }] }, { key, timeoutMs: 300_000 });
    return { text: textOf(r.parts), model: r.model, usage: r.usage };
  } finally { await deleteFile(key, file?.name); }
}

// ---------------------------------------------------------------------------------------------
// Pictures (own key only, unless IMAGES_ON_SHARED_KEY): a prompt, optionally with pictures to edit.

// Without a Gemini key that can make pictures, new pictures come from Pollinations instead (free,
// no key; checked live 2026-12-05: a 512×512 JPEG in about 9 s). Only the prompt is sent. It cannot
// edit pictures, so editing still needs the person's own Gemini key.
export const freeImagesOn = () => Boolean(media().freeImagesUrl);

// Picture shapes: pixel sizes for Pollinations, the aspectRatio setting for Gemini.
const SHAPES = { square: [1024, 1024, '1:1'], portrait: [768, 1024, '3:4'], landscape: [1024, 768, '4:3'] };

async function freeImage(prompt, aspect) {
  const [width, height] = SHAPES[aspect] ?? SHAPES.square;
  const url = `${media().freeImagesUrl}/${encodeURIComponent(prompt.slice(0, 900))}?${new URLSearchParams({ width: String(width), height: String(height), nologo: 'true', safe: 'true', seed: String(Math.floor(Math.random() * 1e9)) })}`;
  let res;
  try {
    res = await fetcher(url, { headers: { accept: 'image/*' }, signal: AbortSignal.timeout(media().freeImagesTimeoutMs) });
  } catch (err) {
    throw new AiError(err.name === 'TimeoutError' ? 'ai_timeout' : 'ai_unavailable', { detail: `pollinations: ${err.message}` });
  }
  const mime = (res.headers.get('content-type') ?? '').split(';')[0].trim();
  if (!res.ok || !/^image\//.test(mime)) throw new AiError('ai_unavailable', { detail: `pollinations answered ${res.status} ${mime}` });
  return { mime, data: Buffer.from(await res.arrayBuffer()), note: '', model: 'pollinations' };
}

export async function makeImage(user, { prompt, images = [], aspect = 'square' }) {
  if (!media().imagesOnSharedKey && freeImagesOn() && !(await ownKeyFor(user))) {
    if (images.length) throw new HttpError(403, 'needs_own_key', 'Editing pictures needs your own Gemini key (Settings → AI key, with billing on in Google AI Studio). Making new pictures works without one.');
    return freeImage(prompt, aspect);
  }
  const key = await keyFor(user, { ownOnly: !media().imagesOnSharedKey });
  const r = await generate(media().image, {
    contents: [{ parts: [...images.map((i) => ({ inlineData: { mimeType: i.mime, data: i.data.toString('base64') } })), { text: prompt }] }],
    generationConfig: { responseModalities: ['TEXT', 'IMAGE'], ...(aspect !== 'square' && SHAPES[aspect] && { imageConfig: { aspectRatio: SHAPES[aspect][2] } }) },
  }, { key, timeoutMs: 180_000 });
  const img = r.parts.find((p) => p.inlineData && /^image\//.test(p.inlineData.mimeType))?.inlineData;
  if (!img) throw new AiError('ai_empty', { message: 'No picture came back. Try describing it differently.' });
  return { mime: img.mimeType, data: Buffer.from(img.data, 'base64'), note: textOf(r.parts), model: r.model };
}

// ---------------------------------------------------------------------------------------------
// Live: a one-use token for the browser, locked to the model, voice and instructions.

export async function liveToken(user, { system, voice, minutes }) {
  const key = await keyFor(user);
  const model = media().live;
  const res = await fetcher(`${base()}/v1alpha/auth_tokens`, {
    method: 'POST', headers: { 'x-goog-api-key': key.apiKey, 'content-type': 'application/json' },
    body: JSON.stringify({
      uses: 1,
      expireTime: new Date(Date.now() + minutes * 60_000).toISOString(),
      newSessionExpireTime: new Date(Date.now() + 60_000).toISOString(),
      bidiGenerateContentSetup: {
        model: `models/${model}`,
        systemInstruction: { parts: [{ text: system }] },
        generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } } },
        inputAudioTranscription: {}, outputAudioTranscription: {},
      },
      fieldMask: '',
    }),
    signal: AbortSignal.timeout(15_000),
  }).catch((err) => { throw new AiError('ai_unavailable', { detail: err.message }); });
  if (key.shared) await noteRequest(model);
  if (!res.ok) throw await httpError(res, model);
  const j = await res.json();
  return { token: j.name, model, expiresAt: new Date(Date.now() + minutes * 60_000) };
}
