import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { config } from '../config.js';
import { requireDb } from '../db.js';
import { validate } from '../middleware/validate.js';
import { requireAuth, track } from '../middleware/requireAuth.js';
import { requireFeature } from '../services/site.service.js';
import { createAiLimiter } from '../middleware/rateLimits.js';
import { objectId } from '../schemas/auth.schemas.js';
import * as ctrl from '../controllers/document.controller.js';
import { requireAuthConfigured } from './auth.routes.js';

export const documentParams = z.object({ id: objectId });
export const chatDocumentParams = z.object({ id: objectId, documentId: objectId });
export const attachSchema = z.object({ documentId: objectId });
const uploadFields = z.object({ chatId: objectId.optional() });

// Kept in memory (never written to disk); only the extracted text is stored.
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: config.documents.maxUploadBytes, files: 1 } });

// /api/documents: my uploaded PDFs.
export function documentRouter() {
  const router = Router();
  router.use(requireAuthConfigured, requireDb, requireAuth);
  router.get('/', ctrl.list);
  router.post('/', requireFeature('documents'), createAiLimiter(), track('pdf_upload'), upload.single('file'), validate({ body: uploadFields }), ctrl.upload);
  router.get('/:id', validate({ params: documentParams }), ctrl.get);
  router.delete('/:id', validate({ params: documentParams }), ctrl.remove);
  return router;
}
