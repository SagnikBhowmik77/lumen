import * as chats from '../services/chat.service.js';
import { editMessage, regenerateReply, sendMessage, stopReply } from '../services/reply.service.js';
import { eventFromMessage, translateMessage } from '../services/extras.service.js';
import * as tools from '../services/chatTools.service.js';
import { createShare, listShares } from '../services/library.service.js';
import { publishReactions } from '../realtime.js';
import { usageFor } from '../services/usage.service.js';
import { publishBranch, publishReplyDone, streamTo } from '../realtime.js';

export async function list(req, res) {
  res.json(await chats.listChats(req.user, req.valid.query));
}

export async function create(req, res) {
  res.status(201).json({ chat: await chats.createChat(req.user, req.valid.body) });
}

export async function get(req, res) {
  res.json(await chats.getChat(req.user, req.valid.params.id));
}

export async function update(req, res) {
  res.json({ chat: await chats.updateChat(req.user, req.valid.params.id, req.valid.body) });
}

export async function remove(req, res) {
  const { deleteChat } = await import('../services/trash.service.js');
  res.json({ deleted: await deleteChat(req.user, req.valid.params.id, { forever: req.query.forever === 'true' }) });
}

export async function search(req, res) {
  res.json(await chats.searchChats(req.user, req.valid.query));
}

export async function tags(req, res) {
  res.json({ tags: await chats.listTags(req.user) });
}

// Without streaming for this caller: answers once the whole reply is ready (the streamed version is
// the Socket.IO connection). Devices that have the chat open still see it stream. Returns the
// chat, its messages and the new reply. If the caller hangs up, the reply is stopped.
async function respondWithReply(req, res, run) {
  const ctrl = new AbortController();
  res.on('close', () => { if (!res.writableFinished) ctrl.abort(); });
  const result = await run(streamTo(req.user, req.valid.params.id, { signal: ctrl.signal }));
  // Phase J: a room message the AI does not answer has no reply; skipped says why.
  if (result.reply) await publishReplyDone(req.user, result);
  const view = await chats.chatWithMessages(req.user, result.chat);
  res.status(201).json({
    ...view, message: view.messages.find((m) => m.id === String(result.userMessage?._id)) ?? null,
    reply: result.reply ? view.messages.find((m) => m.id === String(result.reply._id)) : null,
    ...(result.skipped && { skipped: result.skipped }), usage: await usageFor(req.user),
  });
}

export function send(req, res) {
  const { content, attachments, imageIds, webSearch, anonymous } = req.valid.body;
  return respondWithReply(req, res, (callbacks) => sendMessage(req.user, req.valid.params.id, content, callbacks, { attachments, imageIds, webSearch, anonymous }));
}

export function regenerate(req, res) {
  return respondWithReply(req, res, (callbacks) => regenerateReply(req.user, req.valid.params.id, req.valid.params.messageId, callbacks, req.valid.body ?? {}));
}

export function edit(req, res) {
  const { id, messageId } = req.valid.params;
  return respondWithReply(req, res, (callbacks) => editMessage(req.user, id, messageId, req.valid.body.content, callbacks));
}

export async function branch(req, res) {
  const view = await chats.switchBranch(req.user, req.valid.params.id, req.valid.body);
  publishBranch(req.user, view);
  res.json(view);
}

export async function stop(req, res) {
  res.json({ stopped: await stopReply(req.user, req.valid.params.id) });
}

export async function rate(req, res) {
  const { id, messageId } = req.valid.params;
  res.json({ feedback: await chats.rateReply(req.user, id, messageId, req.valid.body) });
}

export async function unrate(req, res) {
  const { id, messageId } = req.valid.params;
  await chats.removeRating(req.user, id, messageId);
  res.status(204).end();
}

export async function translate(req, res) {
  const { id, messageId } = req.valid.params;
  res.json({ translation: await translateMessage(req.user, id, messageId, req.valid.body.language) });
}

export async function calendar(req, res) {
  const { id, messageId } = req.valid.params;
  res.json(await eventFromMessage(req.user, id, messageId));
}

export async function fork(req, res) {
  const { id, messageId } = req.valid.params;
  res.status(201).json(await tools.forkChat(req.user, id, messageId));
}

export async function thread(req, res) {
  const { id, messageId } = req.valid.params;
  const result = await tools.openThread(req.user, id, messageId);
  res.status(result.created ? 201 : 200).json(result);
}

export async function merge(req, res) {
  res.json(await tools.mergeThread(req.user, req.valid.params.id));
}

export async function pin(req, res) {
  const { id, messageId } = req.valid.params;
  res.json(await tools.setPinned(req.user, id, messageId, req.method === 'PUT'));
}

export async function react(req, res) {
  const { id, messageId } = req.valid.params;
  const result = await tools.toggleReaction(req.user, id, messageId, req.valid.body.emoji);
  publishReactions(result);
  res.json(result);
}

export async function versions(req, res) {
  const { id, messageId } = req.valid.params;
  res.json(await tools.messageVersions(req.user, id, messageId));
}

export async function exportChat(req, res) {
  const file = await tools.exportChat(req.user, req.valid.params.id, req.valid.query.format);
  res.set('content-type', file.contentType);
  res.set('content-disposition', `attachment; filename="${file.filename}"`);
  res.send(file.body);
}

export async function share(req, res) {
  res.status(201).json({ share: await createShare(req.user, req.valid.params.id) });
}

export async function shares(req, res) {
  res.json(await listShares(req.user, req.valid.params.id));
}
