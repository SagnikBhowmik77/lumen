import { rateLimit } from 'express-rate-limit';
import { config } from '../config.js';
import { HttpError } from '../errors.js';

const limited = (message) => (_req, _res, next) => next(new HttpError(429, 'rate_limited', message));

// AI requests per person per minute (the daily limit is separate): protects the free Gemini
// quota from bursts. Use after requireAuth.
export function createAiLimiter() {
  return rateLimit({
    windowMs: 60 * 1000,
    // Read per request: admins can change it from the dashboard (Phase Z2).
    limit: () => config.rateLimit.aiPerMinute,
    keyGenerator: (req) => String(req.user._id),
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: limited('Slow down a little: too many messages in a minute.'),
  });
}

// Created per app instance so each test server starts with fresh counters.
export function createAuthLimiters() {
  return {
    // Only failed logins count, so someone who logs in often is never locked out.
    login: rateLimit({
      windowMs: 15 * 60 * 1000,
      limit: config.rateLimit.loginMax,
      skipSuccessfulRequests: true,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      handler: limited('Too many failed login attempts. Try again in 15 minutes.'),
    }),
    register: rateLimit({
      windowMs: 60 * 60 * 1000,
      limit: config.rateLimit.registerMax,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      handler: limited('Too many accounts created from this network. Try again later.'),
    }),
  };
}
