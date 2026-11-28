import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { config } from './config.js';
import { errorHandler, notFound } from './errors.js';
import { dbStatus } from './db.js';
import { authRouter } from './routes/auth.routes.js';
import { meRouter } from './routes/me.routes.js';
import { aiRouter } from './routes/ai.routes.js';
import { chatRouter } from './routes/chat.routes.js';
import { personaRouter } from './routes/persona.routes.js';
import { memoryRouter } from './routes/memory.routes.js';
import { documentRouter } from './routes/document.routes.js';
import { roomRouter } from './routes/room.routes.js';
import { adminRouter } from './routes/admin.routes.js';
import { notificationRouter, pushRouter, siteRouter } from './routes/platform.routes.js';
import { bookmarkRouter, promptRouter, shareRouter } from './routes/library.routes.js';
import { canvasRouter, uploadRouter } from './routes/media.routes.js';
import { toolsRouter } from './routes/tools.routes.js';
import { learningRouter } from './routes/learning.routes.js';
import { timeRouter } from './routes/time.routes.js';
import { quotaRouter } from './routes/quota.routes.js';
import { securityRouter } from './routes/security.routes.js';
import { communityRouter } from './routes/community.routes.js';
import { developerRouter, v1Router } from './routes/developer.routes.js';
import { bridgesRouter } from './routes/bridges.routes.js';
import { brainRouter } from './routes/brain.routes.js';
import { agentRouter, automationRouter, integrationsRouter, mcpRouter } from './routes/automation.routes.js';
import { studioRouter } from './routes/studio.routes.js';
import { indiaRouter } from './routes/india.routes.js';
import { lifeRouter } from './routes/life.routes.js';
import { playRouter, roomGamesRouter } from './routes/games.routes.js';
import { specialRouter } from './routes/special.routes.js';
import { billingRouter, creatorsRouter, publicWidgetRouter, schoolRouter, widgetScript, widgetsRouter } from './routes/business.routes.js';
import { compressJson } from './middleware/compress.js';
import { rateLimit } from 'express-rate-limit';
import { verifyToken } from './services/auth.service.js';

// At most 20 error reports a minute from one address.
const clientErrorLimit = rateLimit({ windowMs: 60_000, limit: 20, standardHeaders: 'draft-7', legacyHeaders: false });

export function createApp() {
  const app = express();
  app.set('trust proxy', config.trustProxy);
  app.disable('x-powered-by');

  app.use(helmet());
  // Phase X: the website widget's script and public endpoints answer any site (each widget checks its own list).
  app.get('/widget.js', widgetScript);
  app.use('/api/widget', publicWidgetRouter());
  app.use(cors({
    origin: config.clientOrigins,
    allowedHeaders: ['Content-Type', 'Authorization'],
  }));
  // Room for pasted attachments (up to 60,000 characters, e.g. Bengali at 3 bytes each).
  // WhatsApp signs the exact bytes it sends, so the bridge webhooks keep the raw body too.
  // Phase T: gzip JSON answers (low-data mode helps everyone on slow connections).
  app.use(compressJson);
  app.use(express.json({ limit: '400kb', verify: (req, _res, buf) => { if (req.originalUrl.startsWith('/api/bridges/') || req.originalUrl.startsWith('/api/billing/webhook')) req.rawBody = buf; } }));

  // The bare backend URL says what it is, instead of a 404, for anyone who opens it in a browser.
  app.get('/', (_req, res) => {
    res.json({
      service: 'lumen-api',
      status: 'running',
      message: 'Lumen backend API. The chat app itself is at the "app" link; every API route is under /api.',
      health: '/api/health',
      app: config.appUrl,
    });
  });

  // 200 only when the database is really connected; 503 with the reason otherwise
  // (the reason is hidden in production so connection details never leak).
  app.get('/api/health', (_req, res) => {
    const database = dbStatus();
    if (config.env === 'production') delete database.problem;
    res.status(database.connected ? 200 : 503).json({
      ok: database.connected,
      service: 'lumen-api',
      time: new Date().toISOString(),
      database,
    });
  });

  // Phase P: the public status page's data, and errors the app reports from the browser.
  app.get('/api/status', async (_req, res) => {
    const { publicStatus } = await import('./services/monitoring.service.js');
    res.set('Cache-Control', 'no-store').json(await publicStatus());
  });
  app.post('/api/client-errors', clientErrorLimit, async (req, res) => {
    const b = req.body ?? {};
    if (typeof b.message !== 'string' || !b.message.trim()) return res.status(400).json({ error: { code: 'validation_failed', message: 'message is required' } });
    const { reportError } = await import('./services/monitoring.service.js');
    let userId = null;
    const [scheme, token] = (req.get('authorization') || '').split(' ');
    if (scheme === 'Bearer' && token) userId = (await verifyToken(token).catch(() => null))?.user?._id ?? null;
    await reportError({ source: 'client', message: String(b.message).slice(0, 500), stack: String(b.stack ?? '').slice(0, 4000), path: String(b.path ?? '').split(/[?#]/)[0].slice(0, 200), userId });
    res.status(204).end();
  });

  app.use('/api/auth', authRouter());
  app.use('/api/me', meRouter());
  app.use('/api/ai', aiRouter());
  app.use('/api/chats/:id/games', roomGamesRouter()); // phase V (before the chat routes)
  app.use('/api/chats', chatRouter());
  app.use('/api/personas', personaRouter());
  app.use('/api/memories', memoryRouter());
  app.use('/api/documents', documentRouter());
  app.use('/api/rooms', roomRouter());
  app.use('/api/admin', adminRouter());
  app.use('/api/site', siteRouter());
  app.use('/api/notifications', notificationRouter());
  app.use('/api/push', pushRouter());
  app.use('/api/bookmarks', bookmarkRouter());
  app.use('/api/prompts', promptRouter());
  app.use('/api/shares', shareRouter());
  app.use('/api/uploads', uploadRouter());
  app.use('/api/canvases', canvasRouter());
  app.use('/api/tools', toolsRouter());
  app.use('/api/learn', learningRouter());
  app.use('/api/time', timeRouter());
  app.use('/api/quota', quotaRouter());
  app.use('/api/security', securityRouter());
  app.use('/api/community', communityRouter());
  app.use('/api/developer', developerRouter());
  app.use('/api/v1', v1Router());
  app.use('/api/bridges', bridgesRouter());
  app.use('/api/brain', brainRouter());
  app.use('/api/automations', automationRouter());
  app.use('/api/agent', agentRouter());
  app.use('/api/mcp', mcpRouter());
  app.use('/api/integrations', integrationsRouter());
  app.use('/api/studio', studioRouter());
  app.use('/api/india', indiaRouter());
  app.use('/api/life', lifeRouter());
  app.use('/api/play', playRouter());
  app.use('/api/special', specialRouter());
  app.use('/api/widgets', widgetsRouter());
  app.use('/api/billing', billingRouter());
  app.use('/api/school', schoolRouter());
  app.use('/api/creators', creatorsRouter());

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
