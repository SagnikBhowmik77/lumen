import { HttpError } from '../errors.js';
import { User } from '../models/index.js';
import { verifyToken } from '../services/auth.service.js';
import { getSite } from '../services/site.service.js';
import { trackFeature } from '../services/featureUsage.service.js';
import { assertKidsAllowed } from '../services/special.service.js';

// 503 for everyone but admins while an admin has maintenance mode on.
export async function assertNotMaintenance(user) {
  if (user?.role === 'admin') return;
  const site = await getSite();
  if (site.maintenance?.on) {
    throw new HttpError(503, 'maintenance', site.maintenance.message || 'Lumen is down for maintenance. Please try again soon.');
  }
}

// Counts one use of a feature (admin stats). Use after requireAuth.
export const track = (feature) => (req, _res, next) => { trackFeature(req.user, feature); next(); };

const ACTIVE_EVERY_MS = 5 * 60 * 1000;

// Protects a route: needs "Authorization: Bearer <token>". Sets req.user (the User document)
// and req.auth (the token's claims). Express 5 passes thrown errors to the error handler.
export async function requireAuth(req, _res, next) {
  const [scheme, token] = (req.get('authorization') || '').split(' ');
  if (scheme !== 'Bearer' || !token) {
    throw new HttpError(401, 'auth_required', 'Please log in to continue');
  }
  const { user, claims } = await verifyToken(token);
  await assertNotMaintenance(user);
  req.user = user;
  req.auth = claims;
  // Phase W: kids mode keeps a child away from rooms, community, developer tools and account changes.
  assertKidsAllowed(user, req.method, req.originalUrl);
  // "Last active" for the admin panel, written at most every 5 minutes per person.
  const now = Date.now();
  if (!user.lastActiveAt || now - user.lastActiveAt.getTime() > ACTIVE_EVERY_MS) {
    user.lastActiveAt = new Date(now);
    User.updateOne({ _id: user._id }, { $set: { lastActiveAt: user.lastActiveAt } }).catch(() => {});
  }
  next();
}

// Use after requireAuth.
export function requireAdmin(req, _res, next) {
  if (req.user?.role !== 'admin') throw new HttpError(403, 'admin_only', 'Only admins can do this');
  next();
}
