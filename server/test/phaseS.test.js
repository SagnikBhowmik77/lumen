// Phase S: the studio — live tokens, the recorder, two-voice podcasts, video summaries, pictures.
import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer } from './helpers.js';
import { backgroundKind, extrasResponse, fakeGemini, isEmbedCall, embeddingResponse, jsonResponse, replyEvents, sseResponse } from './fakeGemini.js';
import { config } from '../src/config.js';
import { __setGeminiFetch } from '../src/ai/gemini.js';
import { __setMediaFetch, wavFrom } from '../src/ai/geminiMedia.js';
import { flushBackground } from '../src/services/background.js';
import { encryptKey } from '../src/services/aiKey.service.js';
import { removeUnsentImages } from '../src/services/upload.service.js';
import { GeneratedImage, LiveSession, Message, Podcast, Recording, Upload, Usage, User, VideoSummary } from '../src/models/index.js';

let t;
const perDayBefore = { ...config.ai.media.perDay };
before(async () => { t = await startTestServer(); });
after(() => t.stop());
afterEach(async () => {
  await flushBackground();
  __setGeminiFetch(null, null); __setMediaFetch(null);
  Object.assign(config.ai.media.perDay, perDayBefore);
});

let seq = 0;
const signUp = async (name = 'Asha') => {
  const r = (await t.api('POST', '/api/auth/register', { body: { name, email: `ps${++seq}@example.com`, password: 'correct horse 1' } })).body;
  return { ...r, id: (await User.findOne({ email: r.user.email }))._id };
};
const textOf = (c) => c.body.input?.at(-1)?.content?.find((x) => x.type === 'text')?.text ?? '';
function ai(reply) {
  const f = fakeGemini((c) => {
    if (isEmbedCall(c)) return embeddingResponse(c);
    if (backgroundKind(c)) return extrasResponse();
    return sseResponse(replyEvents(reply(textOf(c), c)));
  });
  __setGeminiFetch(f.fn, async () => {});
  return f;
}
const messages = async (id) => (await Usage.findOne({ user: id }))?.messages ?? 0;
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40, 7)]);

// A fake Google for media calls: handlers by kind; every call is recorded.
function fakeMedia(handlers) {
  const calls = [];
  const fn = async (url, init = {}) => {
    const u = String(url);
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : null;
    const call = { url: u, method: init.method ?? 'GET', headers: init.headers ?? {}, body };
    calls.push(call);
    const model = /models\/([^:]+):generateContent/.exec(u)?.[1];
    if (u.endsWith('/v1alpha/auth_tokens')) return handlers.token(call);
    if (u.startsWith(config.ai.media.freeImagesUrl + '/') && handlers.free) return handlers.free(call);
    if (model) return handlers.generate(model, call);
    if (u.includes('/upload/v1beta/files')) return new Response('{}', { status: 200, headers: { 'x-goog-upload-url': 'https://upload.example/session-1' } });
    if (u === 'https://upload.example/session-1') return jsonResponse(200, { file: { name: 'files/abc', uri: 'https://generativelanguage.example/files/abc', state: 'ACTIVE', mimeType: 'video/mp4' } });
    if (call.method === 'DELETE') return new Response(null, { status: 200 });
    return jsonResponse(404, { error: { message: 'unexpected' } });
  };
  __setMediaFetch(fn);
  return calls;
}
const parts = (...p) => jsonResponse(200, { candidates: [{ content: { parts: p } }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 20 } });
const upload = (token, path, fields, file) => {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  if (file) form.append('file', new Blob([file.data], { type: file.type }), file.name);
  return fetch(t.base + path, { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: form }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => null) }));
};

test('live: a one-use token locked to the model and instructions; one session at a time; the transcript saved as a chat', async () => {
  const me = await signUp();
  const calls = fakeMedia({ token: () => jsonResponse(200, { name: 'auth_tokens/one-use-123' }) });
  const r = await t.api('POST', '/api/studio/live', { token: me.token, body: { mode: 'camera', language: 'bn', voice: 'Puck' } });
  assert.equal(r.status, 201);
  assert.equal(r.body.token, 'auth_tokens/one-use-123');
  assert.equal(r.body.model, config.ai.media.live);
  const sent = calls[0].body;
  assert.equal(sent.uses, 1);
  assert.equal(sent.bidiGenerateContentSetup.model, `models/${config.ai.media.live}`);
  assert.match(sent.bidiGenerateContentSetup.systemInstruction.parts[0].text, /showing you their phone or laptop camera.*Speak in Bengali/s);
  assert.equal(sent.bidiGenerateContentSetup.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName, 'Puck');
  assert.ok(!JSON.stringify(r.body).includes(config.ai.gemini.apiKey || 'never'), 'the server key never goes to the browser');
  assert.equal(await messages(me.id), 1);
  assert.equal((await t.api('POST', '/api/studio/live', { token: me.token, body: { mode: 'voice' } })).body.error.code, 'live_busy');

  const done = (await t.api('POST', `/api/studio/live/${r.body.id}/finish`, { token: me.token, body: { save: true, transcript: [
    { role: 'user', text: 'What is this plant?' }, { role: 'assistant', text: 'It looks like a tulsi plant.' },
  ] } })).body.session;
  assert.equal(done.lines, 2);
  const reply = await Message.findOne({ conversation: done.chatId, role: 'assistant' });
  assert.match(reply.content, /\*\*You:\*\* What is this plant\?\n\n\*\*Lumen:\*\* It looks like a tulsi plant\./);
  // Ended: a new one may start. A failed token gives the message back.
  fakeMedia({ token: () => jsonResponse(503, { error: { message: 'overloaded' } }) });
  assert.equal((await t.api('POST', '/api/studio/live', { token: me.token, body: { mode: 'voice' } })).status, 503);
  assert.equal(await messages(me.id), 1);
  const other = await signUp('Ravi');
  assert.equal((await t.api('POST', `/api/studio/live/${r.body.id}/finish`, { token: other.token, body: {} })).status, 404);
});

test('recorder: audio → transcript → summary and action items; no speech gives the message back', async () => {
  const me = await signUp();
  const calls = fakeMedia({ generate: (model) => parts({ text: `[00:03] Speaker 1: Submit the lab report by Friday.\n[00:09] Speaker 2: I will bring the slides. (${model})` }) });
  const f = ai(() => JSON.stringify({ summary: '- Lab report due Friday [00:03]', actionItems: [{ text: 'Submit the lab report', who: '', when: 'Friday' }, { who: 'nobody' }] }));
  assert.equal((await upload(me.token, '/api/studio/recordings', {}, { data: Buffer.from('not audio'), type: 'text/plain', name: 'a.txt' })).body.error.code, 'not_audio');
  const r = await upload(me.token, '/api/studio/recordings', { title: 'Chemistry class', kind: 'lecture', seconds: '1800' }, { data: Buffer.alloc(2000, 1), type: 'audio/webm', name: 'class.webm' });
  assert.equal(r.status, 202);
  assert.equal(r.body.recording.status, 'processing');
  await flushBackground();
  const rec = (await t.api('GET', `/api/studio/recordings/${r.body.recording.id}`, { token: me.token })).body.recording;
  assert.equal(rec.status, 'done');
  assert.match(rec.transcript, /^\[00:03\] Speaker 1: Submit the lab report by Friday\./);
  assert.ok(rec.transcript.includes(config.ai.media.transcribe[0]), 'the transcription model was tried first');
  assert.equal(calls[0].body.contents[0].parts[0].inlineData.mimeType, 'audio/webm');
  assert.deepEqual(rec.actionItems, [{ text: 'Submit the lab report', who: '', when: 'Friday' }]);
  assert.match(f.calls.at(-1).body.input.at(-1).content.at(-1).text, /transcript of a lecture/);
  assert.equal(await messages(me.id), 1);
  const chat = (await t.api('POST', `/api/studio/recordings/${rec.id}/chat`, { token: me.token })).body;
  assert.match((await Message.findOne({ conversation: chat.chatId, role: 'assistant' })).content, /## Action items\n- \[ \] Submit the lab report \(Friday\)/);

  fakeMedia({ generate: () => parts({ text: 'NO_SPEECH' }) });
  const silent = (await upload(me.token, '/api/studio/recordings', {}, { data: Buffer.alloc(100, 0), type: 'audio/ogg', name: 's.ogg' })).body.recording;
  await flushBackground();
  const failed = await Recording.findById(silent.id);
  assert.equal(failed.status, 'failed');
  assert.match(failed.error, /No speech/);
  assert.equal(await messages(me.id), 1, 'the failed one was given back');
});

test('recorder: a transcript without times gets a summary without times (seen live: they were made up)', async () => {
  const me = await signUp();
  fakeMedia({ generate: () => parts({ text: 'আজ আমরা সালোকসংশ্লেষণ নিয়ে কথা বলব।' }) });
  const f = ai(() => JSON.stringify({ summary: 'markdown: - Photosynthesis', actionItems: [] }));
  const r = await upload(me.token, '/api/studio/recordings', {}, { data: Buffer.alloc(500, 1), type: 'audio/wav', name: 'a.wav' });
  await flushBackground();
  const rec = (await t.api('GET', `/api/studio/recordings/${r.body.recording.id}`, { token: me.token })).body.recording;
  assert.equal(rec.summary, '- Photosynthesis', 'the echoed "markdown:" label is dropped');
  const prompt = f.calls.at(-1).body.input.at(-1).content.at(-1).text;
  assert.match(prompt, /Do not add any times/);
  assert.ok(!/\[mm:ss\] time/.test(prompt));
});

test('podcast: a script in two voices, the next TTS model when one is busy, audio served with byte ranges', async () => {
  const me = await signUp();
  const lines = Array.from({ length: 14 }, (_, i) => ({ speaker: i % 2 ? 'Arjun' : 'Riya', text: `কথা ${i + 1}` }));
  const seen = {};
  ai((text) => { seen.prompt = text; return JSON.stringify({ title: 'সালোকসংশ্লেষণ', lines: [...lines, { speaker: 'Narrator', text: 'dropped' }] }); });
  const pcm = Buffer.alloc(24000 * 2, 1); // one second
  const calls = fakeMedia({ generate: (model) => (model === config.ai.media.tts[0]
    ? jsonResponse(503, { error: { message: 'high demand' } })
    : parts({ inlineData: { mimeType: 'audio/wav', data: wavFrom(pcm).toString('base64') } })) });
  const r = await t.api('POST', '/api/studio/podcasts', { token: me.token, body: { text: 'Photosynthesis makes sugar from light.', language: 'bn', minutes: 2 } });
  assert.equal(r.status, 202);
  await flushBackground();
  const p = (await t.api('GET', `/api/studio/podcasts/${r.body.podcast.id}`, { token: me.token })).body.podcast;
  assert.equal(p.status, 'done', p.error);
  assert.match(seen.prompt, /conversation between Riya.*and Arjun.*in Bengali/s);
  assert.match(seen.prompt, /Photosynthesis makes sugar/);
  assert.equal(p.title, 'সালোকসংশ্লেষণ');
  assert.equal(p.script.length, 14, 'only the two hosts');
  const tts = calls.filter((c) => c.url.includes(config.ai.media.tts[1]));
  assert.equal(tts.length, 2, '14 lines in groups of 12');
  assert.deepEqual(tts[0].body.contents[0].parts[0], { text: 'কথা 1', speechMetadata: { speaker: 'Riya' } });
  assert.deepEqual(tts[0].body.generationConfig.speechConfig.multiSpeakerVoiceConfig.speakerVoiceConfigs.map((s) => s.voiceConfig.prebuiltVoiceConfig.voiceName), ['Kore', 'Puck']);
  assert.equal(p.seconds, 3, 'two seconds of speech plus the pauses');

  const full = await fetch(t.base + p.audioUrl);
  assert.equal(full.headers.get('content-type'), 'audio/wav');
  assert.equal((await full.arrayBuffer()).byteLength, (await Upload.findOne({ purpose: 'podcast', owner: me.id })).size);
  const part = await fetch(t.base + p.audioUrl, { headers: { range: 'bytes=0-43' } });
  assert.equal(part.status, 206);
  assert.equal(Buffer.from(await part.arrayBuffer()).toString('ascii', 0, 4), 'RIFF');
  // Kept by the hourly clean-up (it only removes unsent chat images).
  await removeUnsentImages(new Date(Date.now() + 3 * 86_400_000));
  assert.equal(await Upload.countDocuments({ owner: me.id, purpose: 'podcast' }), 1);
  assert.equal((await t.api('DELETE', `/api/studio/podcasts/${p.id}`, { token: me.token })).status, 204);
  assert.equal(await Upload.countDocuments({ owner: me.id, purpose: 'podcast' }), 0);
});

test('video: YouTube links normalised, chapters in seconds, an uploaded file goes through the Files API and is deleted', async () => {
  const me = await signUp();
  assert.equal((await t.api('POST', '/api/studio/videos', { token: me.token, body: { url: 'https://vimeo.com/123' } })).body.error.code, 'bad_video_link');
  const calls = fakeMedia({ generate: () => parts({ text: JSON.stringify({ title: 'Me at the zoo', summary: '- A man at the zoo', chapters: [{ at: '1:05', title: 'Trunks', note: 'long trunks' }, { at: '0:00', title: 'Intro' }] }) }) });
  const r = await t.api('POST', '/api/studio/videos', { token: me.token, body: { url: 'https://youtu.be/jNQXAC9IVRw?si=abc', language: 'en' } });
  assert.equal(r.status, 202);
  await flushBackground();
  const v = (await t.api('GET', `/api/studio/videos/${r.body.video.id}`, { token: me.token })).body.video;
  assert.equal(v.status, 'done', v.error);
  assert.equal(calls[0].body.contents[0].parts[0].fileData.fileUri, 'https://www.youtube.com/watch?v=jNQXAC9IVRw');
  assert.deepEqual(v.chapters.map((c) => [c.at, c.title]), [[0, 'Intro'], [65, 'Trunks']]);
  const chat = (await t.api('POST', `/api/studio/videos/${v.id}/chat`, { token: me.token })).body;
  assert.match((await Message.findOne({ conversation: chat.chatId, role: 'assistant' })).content, /\[1:05\]\(https:\/\/www\.youtube\.com\/watch\?v=jNQXAC9IVRw&t=65s\) \*\*Trunks\*\*/);

  const filed = fakeMedia({ generate: () => parts({ text: JSON.stringify({ title: 'Clip', summary: '- ok', chapters: [] }) }) });
  const up = await upload(me.token, '/api/studio/videos', { language: 'en' }, { data: Buffer.alloc(5000, 2), type: 'video/mp4', name: 'clip.mp4' });
  assert.equal(up.status, 202);
  await flushBackground();
  assert.equal((await VideoSummary.findById(up.body.video.id)).status, 'done');
  assert.equal(filed.find((c) => c.url.includes(':generateContent')).body.contents[0].parts[0].fileData.fileUri, 'https://generativelanguage.example/files/abc');
  assert.ok(filed.some((c) => c.method === 'DELETE' && c.url.endsWith('/v1beta/files/abc')), 'the uploaded copy is deleted');
});

test('video: when every model is briefly "not responding", it waits and tries once more; quota is not retried', async () => {
  const me = await signUp();
  const before = config.ai.media.retryMs;
  config.ai.media.retryMs = 10;
  try {
    let round = 0;
    const calls = fakeMedia({ generate: () => (++round <= config.ai.media.video.length
      ? jsonResponse(503, { error: { message: 'The model is overloaded' } })
      : parts({ text: JSON.stringify({ title: 'GRE Quant in 1 hour', summary: '- Arithmetic, algebra, data', chapters: [{ at: '2:30', title: 'Test format' }] }) })) });
    const r = await t.api('POST', '/api/studio/videos', { token: me.token, body: { url: 'https://www.youtube.com/watch?v=2x4e0YlwjxU', language: 'en' } });
    await flushBackground();
    const v = (await t.api('GET', `/api/studio/videos/${r.body.video.id}`, { token: me.token })).body.video;
    assert.equal(v.status, 'done', v.error);
    assert.equal(v.title, 'GRE Quant in 1 hour');
    assert.equal(calls.filter((c) => c.url.includes(':generateContent')).length, config.ai.media.video.length + 1);

    // Out of quota everywhere: no second round, and an honest message.
    const quota = fakeMedia({ generate: () => jsonResponse(429, { error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: 'Quota exceeded for metric: generate_content_free_tier_requests, limit: 20' } }) });
    const q = await t.api('POST', '/api/studio/videos', { token: me.token, body: { url: 'https://youtu.be/jNQXAC9IVRw', language: 'en' } });
    await flushBackground();
    assert.equal((await t.api('GET', `/api/studio/videos/${q.body.video.id}`, { token: me.token })).body.video.status, 'failed');
    assert.equal(quota.filter((c) => c.url.includes(':generateContent')).length, config.ai.media.video.length);
  } finally {
    config.ai.media.retryMs = before;
  }
});

test('pictures: free from Pollinations without a key (no editing); refused when that is off; made and edited with the person\'s own key', async () => {
  const me = await signUp();
  const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(60, 3)]);
  const free = fakeMedia({ free: () => new Response(JPEG, { status: 200, headers: { 'content-type': 'image/jpeg' } }), generate: () => assert.fail('the shared Gemini key is not used for pictures') });
  const st = (await t.api('GET', '/api/studio/status', { token: me.token })).body;
  assert.deepEqual([st.imagesAvailable, st.imagesSource], [true, 'free']);
  const made0 = await t.api('POST', '/api/studio/images', { token: me.token, body: { prompt: 'a cartoon tea stall in Darjeeling' } });
  assert.equal(made0.status, 201, JSON.stringify(made0.body));
  const asked = new URL(free[0].url);
  assert.equal(decodeURIComponent(asked.pathname.split('/').pop()), 'a cartoon tea stall in Darjeeling');
  assert.equal(asked.searchParams.get('nologo'), 'true');
  assert.deepEqual([asked.searchParams.get('width'), asked.searchParams.get('height')], ['1024', '1024']);
  assert.ok(!free[0].headers['x-goog-api-key'], 'no key goes to Pollinations');
  // A shape: portrait is taller than wide.
  assert.equal((await t.api('POST', '/api/studio/images', { token: me.token, body: { prompt: 'a Kolkata tram in the rain', aspect: 'portrait' } })).status, 201);
  const tall = new URL(free.at(-1).url);
  assert.deepEqual([tall.searchParams.get('width'), tall.searchParams.get('height')], ['768', '1024']);
  assert.equal((await t.api('POST', '/api/studio/images', { token: me.token, body: { prompt: 'x y z', aspect: 'round' } })).status, 400);
  const img0 = await fetch(t.base + made0.body.image.url);
  assert.equal(img0.headers.get('content-type'), 'image/jpeg');
  // Editing needs Gemini: an honest message, nothing sent anywhere.
  const before = free.length;
  const edit0 = await t.api('POST', '/api/studio/images', { token: me.token, body: { prompt: 'make it night', editIds: [made0.body.image.uploadId] } });
  assert.deepEqual([edit0.status, edit0.body.error.code], [403, 'needs_own_key']);
  assert.equal(free.length, before);
  // Pollinations down: the AI-unavailable message.
  fakeMedia({ free: () => new Response('busy', { status: 502, headers: { 'content-type': 'text/plain' } }) });
  assert.equal((await t.api('POST', '/api/studio/images', { token: me.token, body: { prompt: 'a red bus' } })).body.error.code, 'ai_unavailable');
  await GeneratedImage.deleteMany({ user: me.id });

  // With free pictures turned off (FREE_IMAGES_URL=off), the old behaviour: own key needed.
  const url = config.ai.media.freeImagesUrl;
  config.ai.media.freeImagesUrl = '';
  try {
    const calls = fakeMedia({ generate: () => parts({ text: 'Here you go' }, { inlineData: { mimeType: 'image/png', data: PNG.toString('base64') } }) });
    assert.equal((await t.api('GET', '/api/studio/status', { token: me.token })).body.imagesAvailable, false);
    assert.equal((await t.api('POST', '/api/studio/images', { token: me.token, body: { prompt: 'a yellow taxi' } })).body.error.code, 'needs_own_key');
    assert.equal(calls.length, 0, 'nothing sent to Google');
  } finally { config.ai.media.freeImagesUrl = url; }
  const calls = fakeMedia({ generate: () => parts({ text: 'Here you go' }, { inlineData: { mimeType: 'image/png', data: PNG.toString('base64') } }) });

  await User.updateOne({ _id: me.id }, { $set: { aiKey: { cipher: encryptKey('own-key-abcd'), last4: 'abcd', addedAt: new Date() } } });
  assert.equal((await t.api('GET', '/api/studio/status', { token: me.token })).body.imagesAvailable, true);
  const made = await t.api('POST', '/api/studio/images', { token: me.token, body: { prompt: 'a yellow taxi in the rain' } });
  assert.equal(made.status, 201);
  assert.equal(calls[0].headers['x-goog-api-key'], 'own-key-abcd');
  assert.deepEqual(calls[0].body.generationConfig.responseModalities, ['TEXT', 'IMAGE']);
  assert.equal(calls[0].body.generationConfig.imageConfig, undefined);
  assert.equal((await t.api('POST', '/api/studio/images', { token: me.token, body: { prompt: 'a wide river', aspect: 'landscape' } })).status, 201);
  assert.equal(calls.at(-1).body.generationConfig.imageConfig.aspectRatio, '4:3');
  await GeneratedImage.deleteOne({ prompt: 'a wide river' });
  assert.equal(made.body.image.note, 'Here you go');
  const img = await fetch(t.base + made.body.image.url);
  assert.equal(img.headers.get('content-type'), 'image/png');
  // Edit: the earlier picture goes with the prompt.
  const edit = await t.api('POST', '/api/studio/images', { token: me.token, body: { prompt: 'make it night', editIds: [made.body.image.uploadId] } });
  assert.equal(edit.status, 201);
  assert.equal(calls.at(-1).body.contents[0].parts[0].inlineData.mimeType, 'image/png');
  const other = await signUp('Ravi');
  // Someone else's picture can't be used, whatever their key.
  assert.equal((await t.api('POST', '/api/studio/images', { token: other.token, body: { prompt: 'x y z', editIds: [made.body.image.uploadId] } })).body.error.code, 'image_not_found');
  Object.assign(config.ai.media.perDay, { images: 2 });
  assert.equal((await t.api('POST', '/api/studio/images', { token: me.token, body: { prompt: 'a third one' } })).body.error.code, 'studio_limit');
});

test('deleting the account removes recordings, podcasts and their audio, videos, live sessions and pictures', async () => {
  const me = await signUp();
  await Recording.create({ user: me.id, title: 'r', status: 'done' });
  const up = await Upload.create({ owner: me.id, mime: 'audio/wav', purpose: 'podcast', size: 4, data: Buffer.from('RIFF') });
  await Podcast.create({ user: me.id, source: { kind: 'text' }, audio: up._id });
  await VideoSummary.create({ user: me.id, source: { kind: 'youtube', url: 'x' } });
  await LiveSession.create({ user: me.id });
  const pic = await Upload.create({ owner: me.id, mime: 'image/png', purpose: 'generated', size: PNG.length, data: PNG });
  await GeneratedImage.create({ user: me.id, prompt: 'p', upload: pic._id });
  assert.equal((await t.api('DELETE', '/api/me', { token: me.token, body: { password: 'correct horse 1', mode: 'now' } })).status, 200);
  for (const M of [Recording, Podcast, VideoSummary, LiveSession, GeneratedImage]) assert.equal(await M.countDocuments({ user: me.id }), 0, M.modelName);
  assert.equal(await Upload.countDocuments({ owner: me.id }), 0);
});
