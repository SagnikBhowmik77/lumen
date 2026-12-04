import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Load server/.env when it exists (Node's built-in loader; no dotenv needed).
// On Render the variables come from the dashboard instead. Tests never read it.
const envFile = fileURLToPath(new URL('../.env', import.meta.url));
if (existsSync(envFile) && process.env.NODE_ENV !== 'test') process.loadEnvFile(envFile);

const list = (value, fallback) =>
  (value || fallback).split(',').map((s) => s.trim()).filter(Boolean);

export const config = {
  env: process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT) || 8760,
  // Browser origins allowed to call the API (comma-separated).
  clientOrigins: list(process.env.CLIENT_ORIGIN, 'http://localhost:5230'),
  // Behind Render's proxy this must be 1 so rate limits see the real client IP.
  trustProxy: Number(process.env.TRUST_PROXY) || 0,
  // Where the web app lives (shown on the API's root page, used for invite links later).
  appUrl: (process.env.APP_URL || 'http://localhost:5230').replace(/\/+$/, ''),
  // Phase L: this API's public address (OAuth providers send people back here).
  apiUrl: (process.env.API_URL || 'http://localhost:8760').replace(/\/+$/, ''),
  // Phase L: sign in with Google / GitHub. Each is on only when both of its values are set.
  oauth: {
    google: { clientId: process.env.GOOGLE_CLIENT_ID || '', clientSecret: process.env.GOOGLE_CLIENT_SECRET || '' },
    github: { clientId: process.env.GITHUB_CLIENT_ID || '', clientSecret: process.env.GITHUB_CLIENT_SECRET || '' },
  },
  // Phase R: Notion (a public integration). Off until both values are set. Google Calendar, Gmail
  // and Drive use the Google sign-in client above, with extra scopes.
  // Phase T: mandi prices from data.gov.in (a free key from data.gov.in → My account). Off while empty.
  // data.gov.in refuses connections from outside India (checked 2026-12-04: refused from the US and
  // Germany, answers from Mumbai), and this API runs in Oregon. So mandi requests go through the
  // web app's /relay/mandi, which Vercel runs in Mumbai. MANDI_RELAY_URL overrides; "off" calls directly.
  // By default the relay is used whenever the web app is on https (production), never locally.
  india: {
    dataGovKey: (process.env.DATA_GOV_IN_KEY || '').trim(),
    mandiRelay: (() => {
      const set = (process.env.MANDI_RELAY_URL || '').trim();
      if (set) return set === 'off' ? '' : set;
      const app = (process.env.APP_URL || '').replace(/\/+$/, '');
      return app.startsWith('https://') ? `${app}/relay/mandi` : '';
    })(),
  },
  // Phase X: Razorpay. Only rzp_test_ keys work unless RAZORPAY_ALLOW_LIVE=true (charging real money is
  // the owner's decision). Prices in paise; a plan lasts periodDays.
  billing: {
    keyId: (process.env.RAZORPAY_KEY_ID || '').trim(),
    keySecret: (process.env.RAZORPAY_KEY_SECRET || '').trim(),
    webhookSecret: (process.env.RAZORPAY_WEBHOOK_SECRET || '').trim(),
    allowLive: process.env.RAZORPAY_ALLOW_LIVE === 'true',
    proPricePaise: Number(process.env.PRO_PRICE_PAISE) || 9900,
    schoolSeatPaise: Number(process.env.SCHOOL_SEAT_PAISE) || 2900,
    periodDays: 30,
  },
  proDailyLimit: Number(process.env.PRO_DAILY_LIMIT) || 200,
  // Phase Z3: email through Brevo's free plan (BREVO_API_KEY + a verified sender in EMAIL_FROM).
  email: {
    apiKey: (process.env.BREVO_API_KEY || '').trim(),
    from: (process.env.EMAIL_FROM || '').trim(),
    fromName: (process.env.EMAIL_FROM_NAME || 'Lumen').trim(),
  },
  // Phase Z3: chatting needs accepted terms + privacy policy (and a parent's consent under 18).
  requireConsent: process.env.REQUIRE_CONSENT !== 'false',
  // Phase Z3: days between "delete my account" and the actual deletion (signing in cancels it).
  deletionGraceDays: Number(process.env.DELETION_GRACE_DAYS) || 14,
  // Phase Z2: a school plan's daily messages per student (admins can change it in the dashboard).
  schoolDailyLimit: Number(process.env.SCHOOL_DAILY_LIMIT) || Number(process.env.PRO_DAILY_LIMIT) || 200,
  integrations: {
    notion: { clientId: process.env.NOTION_CLIENT_ID || '', clientSecret: process.env.NOTION_CLIENT_SECRET || '' },
  },
  mongodb: mongoConfig(process.env.MONGODB_URI),
  // Optional DNS servers for Node's own lookups (comma-separated), e.g. 1.1.1.1,8.8.8.8.
  dnsServers: list(process.env.DNS_SERVERS, ''),
  jwt: {
    // At least 32 characters; without it the auth routes answer 503 "not configured".
    secret: (process.env.JWT_SECRET || '').length >= 32 ? process.env.JWT_SECRET : null,
    expiresIn: process.env.JWT_EXPIRES_IN || '7d',
    issuer: 'lumen',
  },
  bcryptRounds: Number(process.env.BCRYPT_ROUNDS) || 12,
  // Accounts with these emails get the admin role (on sign-up, and on login if added later).
  adminEmails: list(process.env.ADMIN_EMAILS, '').map((e) => e.toLowerCase()),
  rateLimit: {
    // Failed logins per IP per 15 minutes (successful logins don't count).
    loginMax: Number(process.env.LOGIN_RATE_LIMIT) || 10,
    // New accounts per IP per hour.
    registerMax: Number(process.env.REGISTER_RATE_LIMIT) || 20,
    // AI requests per person per minute (protects the free Gemini quota from bursts).
    aiPerMinute: Number(process.env.AI_RATE_LIMIT) || 20,
  },
  // Live data cards: cricket scores need a free CricketData.org key (weather and currency need none).
  tools: { cricketKey: (process.env.CRICKET_API_KEY || '').trim() },
  // Encrypts people's own Gemini keys. Falls back to a key derived from JWT_SECRET.
  aiKeySecret: process.env.AI_KEY_SECRET || '',
  // Web Push (installable app notifications). Keys from scripts/vapid-keys.mjs; without them
  // notifications stay in-app only.
  push: {
    publicKey: (process.env.VAPID_PUBLIC_KEY || '').trim(),
    privateKey: (process.env.VAPID_PRIVATE_KEY || '').trim(),
    subject: (process.env.VAPID_SUBJECT || 'mailto:admin@example.com').trim(),
  },
  // Timed jobs (reminders, queued questions, digests): how often due jobs are looked for.
  // Phase P: error tracking in Sentry (free tier). Off while empty; errors are still kept in the app.
  sentryDsn: (process.env.SENTRY_DSN || '').trim(),
  // Phase O: abuse alerts fire at these counts.
  abuse: {
    burstMessages: numberOr(process.env.ABUSE_BURST_MESSAGES, 40), // per person in 15 minutes
    apiCallsPerDay: numberOr(process.env.ABUSE_API_CALLS_PER_DAY, 300), // per person
    loginFailures: numberOr(process.env.ABUSE_LOGIN_FAILURES, 10), // per email in 15 minutes
    signupsPerHour: numberOr(process.env.ABUSE_SIGNUPS_PER_HOUR, 20),
    reportsPerChat: numberOr(process.env.ABUSE_REPORTS_PER_CHAT, 3), // open reports in a day
  },
  jobs: {
    pollMs: numberOr(process.env.JOBS_POLL_MS, 15_000),
    enabled: process.env.JOBS_ENABLED !== 'false',
  },
  // The team's time zone: "today" for the daily message limit resets at its midnight.
  timeZone: process.env.APP_TIMEZONE || 'Asia/Kolkata',
  // Messages per person per day (the usage meter). A per-person override lives on the account;
  // admins have no limit unless one is set on their account.
  // 15 by default: the whole app gets only a few dozen free Gemini requests a day (seen live:
  // 20 per model per day), so a bigger allowance would be a promise the app cannot keep.
  dailyMessageLimit: numberOr(process.env.DAILY_MESSAGE_LIMIT, 15),
  // Answers to repeated identical questions are reused for this long.
  cacheTtlHours: numberOr(process.env.CACHE_TTL_HOURS, 24),
  // Group rooms: people in a room besides its owner.
  rooms: {
    maxMembers: numberOr(process.env.ROOM_MAX_MEMBERS, 10),
  },
  // Chat with your PDF. Only the text is kept (no files), so storage stays small on free Atlas.
  documents: {
    maxUploadBytes: numberOr(process.env.DOCUMENT_MAX_MB, 10) * 1024 * 1024,
    maxPages: numberOr(process.env.DOCUMENT_MAX_PAGES, 300),
    maxPerUser: numberOr(process.env.DOCUMENT_MAX_PER_USER, 20),
    maxChunksPerUser: numberOr(process.env.DOCUMENT_MAX_CHUNKS_PER_USER, 3000),
    maxPerChat: numberOr(process.env.DOCUMENT_MAX_PER_CHAT, 5),
    // How many excerpts go into an answer, and how close to the best match they must be.
    topK: numberOr(process.env.DOCUMENT_TOP_K, 6),
    scoreWindow: numberOr(process.env.DOCUMENT_SCORE_WINDOW, 0.12),
  },
  // Phase N: chat with Lumen from Telegram / WhatsApp. Each stays off until its values are set.
  bridges: {
    // From @BotFather. The secret (any long random string) is checked on every update Telegram sends.
    telegram: { botToken: (process.env.TELEGRAM_BOT_TOKEN || '').trim(), webhookSecret: (process.env.TELEGRAM_WEBHOOK_SECRET || '').trim() },
    // Meta WhatsApp Cloud API (developers.facebook.com): access token, phone number ID, the verify
    // token typed into the webhook form, and the app secret that signs each webhook call.
    whatsapp: {
      token: (process.env.WHATSAPP_TOKEN || '').trim(),
      phoneNumberId: (process.env.WHATSAPP_PHONE_NUMBER_ID || '').trim(),
      verifyToken: (process.env.WHATSAPP_VERIFY_TOKEN || '').trim(),
      appSecret: (process.env.WHATSAPP_APP_SECRET || '').trim(),
      // The number people message, digits only with country code (for the wa.me link).
      displayNumber: (process.env.WHATSAPP_DISPLAY_NUMBER || '').replace(/\D/g, ''),
      apiVersion: process.env.WHATSAPP_API_VERSION || 'v21.0',
    },
  },
  ai: {
    provider: 'gemini',
    gemini: {
      // Free key from aistudio.google.com. Never logged or sent to the browser.
      apiKey: (process.env.GEMINI_API_KEY || '').trim(),
      baseUrl: (process.env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com').replace(/\/+$/, ''),
      // Pins the Interactions API behaviour this code was written against.
      apiRevision: process.env.GEMINI_API_REVISION || '2026-05-20',
      // Main chat model, and a faster/cheaper one for small jobs (titles, suggestions, memory).
      // Checked live 2026-11-23: gemini-3.8-flash kept answering 503 "high demand" on the free
      // tier while 3.6-flash and 3.5-flash-lite answered at once.
      model: process.env.GEMINI_MODEL || 'gemini-3.6-flash',
      fastModel: process.env.GEMINI_FAST_MODEL || 'gemini-3.5-flash-lite',
      // Tried in order when the model asked for stays busy, unavailable or silent after its retries
      // (comma-separated; empty = no fallback). Which models are overloaded changes by the hour on
      // the free tier: at one point on 2026-11-23 only gemini-3-flash-preview had capacity.
      fallbackModels: list(process.env.GEMINI_FALLBACK_MODELS ?? process.env.GEMINI_FALLBACK_MODEL, 'gemini-3.5-flash-lite,gemini-3-flash-preview'),
      thinkingLevel: process.env.GEMINI_THINKING_LEVEL || 'low',
      fastThinkingLevel: process.env.GEMINI_FAST_THINKING_LEVEL || 'minimal',
      // Embeddings for "chat with your PDF" (checked live 2026-11-23: normalised 768-number vectors).
      // Changing the model means re-uploading documents: vectors from different models don't mix.
      embedModel: process.env.GEMINI_EMBED_MODEL || 'gemini-embedding-2',
      embedDimensions: numberOr(process.env.GEMINI_EMBED_DIMENSIONS, 768),
    },
    maxOutputTokens: numberOr(process.env.AI_MAX_OUTPUT_TOKENS, 2048),
    // How long to wait for Gemini to respond at all, for the first words of the answer after that
    // (it may think first), for the next words once it is writing, and for the whole answer.
    // Seen live 2026-11-23 on an overloaded free tier: a 200 after 15 s, then no text for 4 minutes.
    // Normally the first words come within 3-10 s, so a stall hands over to the next model quickly.
    firstResponseTimeoutMs: numberOr(process.env.AI_FIRST_RESPONSE_TIMEOUT_MS, 15_000),
    firstTextTimeoutMs: numberOr(process.env.AI_FIRST_TEXT_TIMEOUT_MS, 25_000),
    idleTimeoutMs: numberOr(process.env.AI_IDLE_TIMEOUT_MS, 20_000),
    timeoutMs: numberOr(process.env.AI_TIMEOUT_MS, 90_000),
    // A YouTube video in the message: Gemini watches it before it writes anything (measured
    // 2026-12-04: a 10-minute video took 26 s to the first words), so the waits are longer.
    videoFirstResponseTimeoutMs: numberOr(process.env.AI_VIDEO_FIRST_RESPONSE_TIMEOUT_MS, 60_000),
    videoFirstTextTimeoutMs: numberOr(process.env.AI_VIDEO_FIRST_TEXT_TIMEOUT_MS, 180_000),
    videoTimeoutMs: numberOr(process.env.AI_VIDEO_TIMEOUT_MS, 300_000),
    // Extra attempts on the same model when Gemini is busy (429/5xx) and nothing has streamed yet.
    // Kept low: moving on to a fallback model answers sooner than waiting on an overloaded one.
    retries: numberOr(process.env.AI_RETRIES, 1),
    // How much earlier conversation is sent with each message (characters, newest first).
    historyChars: numberOr(process.env.AI_HISTORY_CHARS, 24_000),
    // Phase S: sound, pictures, video and live (checked on the free key 2026-11-26; see ai/geminiMedia.js).
    media: {
      tts: list(process.env.GEMINI_TTS_MODELS, 'gemini-3.8-flash-lite-tts,gemini-3.8-flash-tts,gemini-2.5-flash-preview-tts'),
      transcribe: list(process.env.GEMINI_TRANSCRIBE_MODELS, 'gemini-3.5-transcribe,gemini-3.5-flash-lite'),
      video: list(process.env.GEMINI_VIDEO_MODELS, 'gemini-3.6-flash,gemini-3.5-flash-lite'),
      // "limit: 0" on the free tier: pictures need a person's own key unless this server's key is paid.
      image: list(process.env.GEMINI_IMAGE_MODELS, 'gemini-3.1-flash-image,gemini-2.5-flash-image'),
      imagesOnSharedKey: process.env.IMAGES_ON_SHARED_KEY === 'true',
      // Without such a key, new pictures come from Pollinations (free, no key). FREE_IMAGES_URL=off turns it off.
      freeImagesUrl: (process.env.FREE_IMAGES_URL ?? 'https://image.pollinations.ai/prompt') === 'off' ? '' : (process.env.FREE_IMAGES_URL || 'https://image.pollinations.ai/prompt').replace(/\/+$/, ''),
      freeImagesTimeoutMs: numberOr(process.env.FREE_IMAGES_TIMEOUT_MS, 90_000),
      live: process.env.GEMINI_LIVE_MODEL || 'gemini-3.8-live',
      liveMinutes: numberOr(process.env.LIVE_MINUTES, 10),
      ttsLinesPerRequest: numberOr(process.env.TTS_LINES_PER_REQUEST, 12),
      filePollMs: numberOr(process.env.GEMINI_FILE_POLL_MS, 2000),
      // How long to wait before one more try when every model said "not responding".
      retryMs: numberOr(process.env.GEMINI_MEDIA_RETRY_MS, 8000),
      maxRecordingBytes: numberOr(process.env.MAX_RECORDING_MB, 25) * 1024 * 1024,
      maxVideoBytes: numberOr(process.env.MAX_VIDEO_MB, 50) * 1024 * 1024,
      maxPodcastBytes: 15 * 1024 * 1024,
      perDay: { live: 5, recordings: 5, podcasts: 3, videos: 5, images: 5 },
    },
  },
};

// Like Number(value) || fallback, but keeps an explicit 0.
function numberOr(value, fallback) {
  if (value === undefined || value === '') return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

// Returns { uri } when usable, or { uri: null, problem } explaining what is missing.
function mongoConfig(raw) {
  const uri = (raw || '').trim();
  if (!uri) return { uri: null, problem: 'MONGODB_URI is not set' };
  if (uri.includes('<db_password>')) {
    return { uri: null, problem: 'MONGODB_URI still contains <db_password>; put the real password in server/.env' };
  }
  if (!/^mongodb(\+srv)?:\/\//.test(uri)) {
    return { uri: null, problem: 'MONGODB_URI must start with mongodb:// or mongodb+srv://' };
  }
  return { uri };
}
