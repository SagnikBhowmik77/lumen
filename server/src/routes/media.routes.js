// Phase C routes:
//   POST   /api/uploads                 one image (multipart "file", PNG/JPEG/WebP/GIF, 5 MB) -> { upload }
//   GET    /api/uploads/:id?exp&sig     the image itself, through a signed link (works in <img>)
//   GET    /api/canvases/:id            a canvas
//   PATCH  /api/canvases/:id            { content?, title? } (hand edit; the old text is kept for undo)
//   POST   /api/canvases/:id/ai         { instruction, start?, end? } AI changes the selected part
//   POST   /api/canvases/:id/undo
//   DELETE /api/canvases/:id
// (Listing and creating canvases: /api/chats/:id/canvases.)
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { requireDb } from '../db.js';
import { validate } from '../middleware/validate.js';
import { requireAuth, track } from '../middleware/requireAuth.js';
import { createAiLimiter } from '../middleware/rateLimits.js';
import { objectId } from '../schemas/auth.schemas.js';
import { HttpError } from '../errors.js';
import { requireFeature } from '../services/site.service.js';
import { MAX_IMAGE_BYTES, checkSignature, readImage, saveImage } from '../services/upload.service.js';
import * as canvases from '../services/canvas.service.js';
import { requireAuthConfigured } from './auth.routes.js';

const idParams = z.object({ id: objectId });
const image = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_IMAGE_BYTES, files: 1 } });

export function uploadRouter() {
  const router = Router();
  router.use(requireDb);
  router.post('/', requireAuthConfigured, requireAuth, requireFeature('images'), createAiLimiter(), image.single('file'),
    async (req, res) => res.status(201).json({ upload: await saveImage(req.user, req.file) }));
  // No login header here (an <img> can't send one): the link's signature is the permission.
  router.get('/:id', validate({ params: idParams, query: z.object({ exp: z.string().max(20), sig: z.string().max(100) }) }), async (req, res) => {
    if (!checkSignature(req.valid.params.id, req.valid.query.exp, req.valid.query.sig)) throw new HttpError(403, 'bad_link', 'This image link has expired; reload the chat');
    const { mime, data } = await readImage(req.valid.params.id);
    // Phase S: podcast audio can be sought (byte ranges).
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.get('range') ?? '');
    if (range && (range[1] || range[2])) {
      const size = data.length;
      const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
      const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
      if (start >= size || start > end) { res.status(416).set('content-range', `bytes */${size}`).end(); return; }
      res.status(206).set({ 'content-range': `bytes ${start}-${end}/${size}`, 'accept-ranges': 'bytes', 'content-type': mime, 'cache-control': 'private, max-age=86400', 'cross-origin-resource-policy': 'cross-origin', 'x-content-type-options': 'nosniff' });
      res.send(data.subarray(start, end + 1));
      return;
    }
    res.set({
      'accept-ranges': 'bytes',
      'content-type': mime,
      'cache-control': 'private, max-age=86400',
      'x-content-type-options': 'nosniff',
      // The app runs on another origin: allow it to show the image.
      'cross-origin-resource-policy': 'cross-origin',
      'content-security-policy': "default-src 'none'",
    });
    res.send(data);
  });
  return router;
}

export const canvasCreateSchema = z.object({
  messageId: objectId.optional(),
  title: z.string().trim().max(120).optional(),
  content: z.string().max(100_000).optional(),
  kind: z.enum(['text', 'code']).optional(),
  language: z.string().trim().max(30).optional(),
}).strict();

const editSchema = z.object({
  instruction: z.string().trim().min(2, 'Say what to change').max(1000),
  start: z.number().int().min(0).optional(),
  end: z.number().int().min(0).optional(),
}).strict();

export function canvasRouter() {
  const router = Router();
  router.use(requireAuthConfigured, requireDb, requireAuth, requireFeature('canvas'));
  router.get('/:id', validate({ params: idParams }), async (req, res) => res.json({ canvas: await canvases.getCanvas(req.user, req.valid.params.id) }));
  router.patch('/:id', validate({ params: idParams, body: z.object({ content: z.string().max(100_000), title: z.string().trim().min(1).max(120) }).partial().strict() }),
    async (req, res) => res.json({ canvas: await canvases.updateCanvas(req.user, req.valid.params.id, req.valid.body) }));
  router.post('/:id/ai', validate({ params: idParams, body: editSchema }), createAiLimiter(), track('canvas_ai_edit'),
    async (req, res) => res.json(await canvases.aiEditCanvas(req.user, req.valid.params.id, req.valid.body)));
  router.post('/:id/undo', validate({ params: idParams }), async (req, res) => res.json({ canvas: await canvases.undoCanvas(req.user, req.valid.params.id) }));
  router.delete('/:id', validate({ params: idParams }), async (req, res) => {
    await canvases.deleteCanvas(req.user, req.valid.params.id);
    res.status(204).end();
  });
  return router;
}
