import * as rooms from '../services/room.service.js';
import { publishRoomUpdate, removeFromChat } from '../realtime.js';

export async function info(req, res) {
  res.json({ room: await rooms.roomInfo(req.user, req.valid.params.id) });
}

// The link is shown once; only its hash is kept.
export async function invite(req, res) {
  res.status(201).json(await rooms.createInvite(req.user, req.valid.params.id));
}

export async function revoke(req, res) {
  res.json({ room: await rooms.revokeInvite(req.user, req.valid.params.id) });
}

export async function preview(req, res) {
  res.json(await rooms.previewInvite(req.user, req.valid.params.token));
}

export async function join(req, res) {
  const result = await rooms.joinRoom(req.user, req.valid.params.token);
  if (result.joined) await publishRoomUpdate(req.user, result.chatId, { joined: { id: String(req.user._id), name: req.user.name } });
  res.status(result.joined ? 201 : 200).json(result);
}

export async function removeMember(req, res) {
  const { id, userId } = req.valid.params;
  const result = await rooms.removeMember(req.user, id, userId);
  if (result.removed) {
    await removeFromChat([userId], id);
    await publishRoomUpdate(req.user, id, { left: { id: userId } });
  }
  res.json({ removed: result.removed });
}

export async function close(req, res) {
  const result = await rooms.closeRoom(req.user, req.valid.params.id);
  await removeFromChat(result.removed, result.chatId);
  res.json({ closed: true, removed: result.removed.length });
}
