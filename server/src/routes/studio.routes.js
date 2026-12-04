// /api/studio: phase S, live and multimodal (signed in).
//   GET  /status                          today's use, daily caps, whether pictures are available
//   Live: POST /live {mode, language, voice} → one-use token for the browser · GET /live
//     POST /live/:id/finish {transcript: [{role, text}], save}
//   Recorder: POST /recordings (multipart: file, title, kind, seconds) · GET /recordings
//     GET /recordings/:id · DELETE /recordings/:id · POST /recordings/:id/chat
//   Podcasts: POST /podcasts {documentId | chatId | text, language, minutes} · GET /podcasts
//     GET /podcasts/:id · DELETE /podcasts/:id
//   Videos: POST /videos {url, language} or multipart (file, language) · GET /videos · GET /videos/:id
//     DELETE /videos/:id · POST /videos/:id/chat
//   Pictures (own key): POST /images {prompt, editIds, aspect} · GET /images · DELETE /images/:id
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { config } from '../config.js';
import { requireDb } from '../db.js';
import { validate } from '../middleware/validate.js';
import { requireAuth, track } from '../middleware/requireAuth.js';
import { createAiLimiter } from '../middleware/rateLimits.js';
import { requireFeature } from '../services/site.service.js';
import { objectId } from '../schemas/auth.schemas.js';
import * as studio from '../services/studio.service.js';
import { requireAuthConfigured } from './auth.routes.js';

const id = validate({ params: z.object({ id: objectId }) });
const language = z.enum(['en', 'bn', 'hi']).default('en');

export function studioRouter() {
  const router = Router();
  router.use(requireAuthConfigured, requireDb, requireAuth);
  const aiLimit = createAiLimiter();
  const audio = multer({ storage: multer.memoryStorage(), limits: { fileSize: config.ai.media.maxRecordingBytes, files: 1 } });
  const video = multer({ storage: multer.memoryStorage(), limits: { fileSize: config.ai.media.maxVideoBytes, files: 1 } });

  router.get('/status', async (req, res) => res.json(await studio.studioStatus(req.user)));

  const live = requireFeature('live_mode');
  router.post('/live', live, aiLimit, validate({ body: z.object({ mode: z.enum(['camera', 'screen', 'voice']), language, voice: z.enum(studio.VOICES).default('Kore') }) }), track('live_start'),
    async (req, res) => res.status(201).json(await studio.startLive(req.user, req.valid.body)));
  router.get('/live', live, async (req, res) => res.json({ sessions: await studio.listLive(req.user) }));
  router.post('/live/:id/finish', live, id, validate({ body: z.object({
    transcript: z.array(z.object({ role: z.enum(['user', 'assistant']), text: z.string().max(8000) })).max(600).default([]), save: z.boolean().default(false),
  }) }), async (req, res) => res.json({ session: await studio.finishLive(req.user, req.valid.params.id, req.valid.body) }));

  const rec = requireFeature('recorder');
  router.post('/recordings', rec, aiLimit, audio.single('file'), validate({ body: z.object({
    title: z.string().trim().max(118).default(''), kind: z.enum(['lecture', 'meeting', 'other']).default('lecture'), seconds: z.coerce.number().int().min(0).max(6 * 3600).default(0),
  }) }), track('recording'), async (req, res) => res.status(202).json({ recording: await studio.createRecording(req.user, { file: req.file, ...req.valid.body }) }));
  router.get('/recordings', rec, async (req, res) => res.json({ recordings: await studio.listRecordings(req.user) }));
  router.get('/recordings/:id', rec, id, async (req, res) => res.json({ recording: await studio.getRecording(req.user, req.valid.params.id) }));
  router.delete('/recordings/:id', rec, id, async (req, res) => { await studio.deleteRecording(req.user, req.valid.params.id); res.status(204).end(); });
  router.post('/recordings/:id/chat', rec, id, async (req, res) => res.json(await studio.recordingToChat(req.user, req.valid.params.id)));

  const pod = requireFeature('podcasts');
  router.post('/podcasts', pod, aiLimit, validate({ body: z.object({
    documentId: objectId.optional(), chatId: objectId.optional(), text: z.string().trim().max(30_000).optional(), language, minutes: z.number().min(1).max(5).default(3),
  }).refine((b) => b.documentId || b.chatId || b.text, { message: 'Pick a file, a chat or paste some text' }) }), track('podcast'),
  async (req, res) => res.status(202).json({ podcast: await studio.createPodcast(req.user, req.valid.body) }));
  router.get('/podcasts', pod, async (req, res) => res.json({ podcasts: await studio.listPodcasts(req.user) }));
  router.get('/podcasts/:id', pod, id, async (req, res) => res.json({ podcast: await studio.getPodcast(req.user, req.valid.params.id) }));
  router.delete('/podcasts/:id', pod, id, async (req, res) => { await studio.deletePodcast(req.user, req.valid.params.id); res.status(204).end(); });

  const vid = requireFeature('video_summary');
  router.post('/videos', vid, aiLimit, video.single('file'), validate({ body: z.object({ url: z.string().trim().max(300).optional(), language }) }), track('video_summary'),
    async (req, res) => res.status(202).json({ video: await studio.createVideoSummary(req.user, { url: req.file ? undefined : req.valid.body.url, file: req.file, language: req.valid.body.language }) }));
  router.get('/videos', vid, async (req, res) => res.json({ videos: await studio.listVideos(req.user) }));
  router.get('/videos/:id', vid, id, async (req, res) => res.json({ video: await studio.getVideo(req.user, req.valid.params.id) }));
  router.delete('/videos/:id', vid, id, async (req, res) => { await studio.deleteVideo(req.user, req.valid.params.id); res.status(204).end(); });
  router.post('/videos/:id/chat', vid, id, async (req, res) => res.json(await studio.videoToChat(req.user, req.valid.params.id)));

  const img = requireFeature('image_studio');
  router.post('/images', img, aiLimit, validate({ body: z.object({ prompt: z.string().trim().min(3).max(2000), editIds: z.array(objectId).max(3).default([]), aspect: z.enum(['square', 'portrait', 'landscape']).default('square') }) }), track('image_make'),
    async (req, res) => res.status(201).json({ image: await studio.makePicture(req.user, req.valid.body) }));
  router.get('/images', img, async (req, res) => res.json({ images: await studio.listPictures(req.user) }));
  router.delete('/images/:id', img, id, async (req, res) => { await studio.deletePicture(req.user, req.valid.params.id); res.status(204).end(); });
  return router;
}
