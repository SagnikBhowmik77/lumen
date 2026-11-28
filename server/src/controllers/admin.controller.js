import * as admin from '../services/admin.service.js';
import { disconnectUser } from '../realtime.js';

export async function overview(req, res) {
  res.json(await admin.overview(req.valid.query));
}

export async function users(req, res) {
  res.json(await admin.listUsers(req.valid.query));
}

// Disabling someone also closes their open live connections straight away.
export async function updateUser(req, res) {
  const user = await admin.updateUser(req.user, req.valid.params.id, req.valid.body);
  if (req.valid.body.disabled === true) disconnectUser(user.id);
  res.json({ user });
}

export async function feedback(req, res) {
  res.json(await admin.listFeedback(req.valid.query));
}
