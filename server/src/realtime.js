// The live connection (Socket.IO, as in the brief): replies stream in word by word, Stop and
// Regenerate, typing indicators, follow-up chips and new chat titles, on every open device.
//
// Rooms: user:<id> (all of a person's devices: sidebar updates) and chat:<id> (everyone viewing
// that chat: the conversation itself).
//
// App -> server (each with an acknowledgement callback answering { ok, ... } or { ok: false, error }):
//   chat:join {chatId}            start receiving a chat's events (answers { replying })
//   chat:leave {chatId}
//   message:send {chatId, content}          answers { messageId } once the question is saved
//   message:regenerate {chatId, messageId}  answers { messageId } of the new reply
//   message:edit {chatId, messageId, content}  new version of a question; answers { messageId }
//   chat:branch {chatId, messageId, index}  show another version; answers { chat, messages }
//   reply:stop {chatId}                     answers { stopped }
//   typing {chatId, typing}                 relayed to the others viewing the chat
// Server -> app:
//   message:new {chatId, message}                 a question was sent (from any device / member)
//   reply:start {chatId, message}                 the AI started answering (show "thinking…")
//   reply:delta {chatId, messageId, text}         the next piece of the answer
//   reply:done {chatId, message}                  final reply: complete | stopped | error
//   reply:suggestions {chatId, messageId, suggestions}
//   typing {chatId, user: {id, name}, typing}
//   chat:branch {chatId, activeLeaf, by}          someone switched versions: reload the chat
//   chat:title {chatId, title}  and  chat:updated {chat}   (sidebar)
//   memory:added {memories}                       Lumen noticed facts about you (show "Memory updated")
//   room:presence {chatId, people}                who is viewing the chat now
//   room:updated {chatId, joined | left}          someone joined or left the room
//   room:removed {chatId}                         you were removed, or the room was closed
//   room:game {chatId, game}                      phase V: a game in the room changed (moves, rounds, end)
import { Server } from 'socket.io';
import { config } from './config.js';
import { HttpError } from './errors.js';
import { Conversation } from './models/index.js';
import { verifyToken } from './services/auth.service.js';
import { loadChat, serializeChat, serializeMessage, switchBranch } from './services/chat.service.js';
import { editMessage, isReplying, regenerateReply, sendMessage, stopReply } from './services/reply.service.js';
import { onTitle } from './services/title.service.js';
import { onSuggestions } from './services/suggestions.service.js';
import { onMemories } from './services/memory.service.js';
import { onDocument } from './services/document.service.js';
import { onNotification } from './services/notification.service.js';
import { trackFeature } from './services/featureUsage.service.js';
import { assertNotMaintenance } from './middleware/requireAuth.js';
import { isEnabled } from './services/site.service.js';
import {
  branchPayload, chatRef, editPayload, regeneratePayload, sendPayload, typingPayload,
} from './schemas/socket.schemas.js';

let io = null;
const unsubscribers = [];

const chatRoom = (chatId) => `chat:${chatId}`;
const userRoom = (userId) => `user:${userId}`;

function emit(rooms, event, payload) {
  if (io && rooms.length) io.to(rooms).emit(event, payload);
}

// Everyone who can see the chat (owner + room members), as user rooms.
async function memberRooms(chatId) {
  const chat = await Conversation.findById(chatId, { owner: 1, room: 1 }).lean();
  if (!chat) return [];
  const ids = [chat.owner, ...(chat.room?.enabled ? chat.room.members.map((m) => m.user) : [])];
  return [...new Set(ids.map(String))].map(userRoom);
}

// Callbacks for reply.service that broadcast a reply as it is written. Used by the socket handlers
// and by the REST routes, so a message sent from one device streams on all the others too.
export function streamTo(user, chatId, extra = {}) {
  const room = [chatRoom(chatId)];
  let replyId = null;
  return {
    signal: extra.signal,
    onUserMessage(message, branch) {
      const plain = { ...message.toObject(), author: { _id: user._id, name: user.name } };
      emit(room, 'message:new', { chatId: String(chatId), message: serializeMessage(plain, { branch }) });
      extra.onUserMessage?.(message);
    },
    onReplyStart(reply, branch) {
      replyId = String(reply._id);
      emit(room, 'reply:start', { chatId: String(chatId), message: serializeMessage(reply.toObject(), { branch }) });
      extra.onReplyStart?.(reply);
    },
    onText(text) {
      emit(room, 'reply:delta', { chatId: String(chatId), messageId: replyId, text });
    },
  };
}

// After a reply has finished (in any state): the final message to the chat, the new chat summary
// (title, counts, order) to every member's sidebar.
export async function publishReplyDone(user, { chat, reply, replyBranch }) {
  const chatId = String(chat._id);
  emit([chatRoom(chatId)], 'reply:done', { chatId, message: serializeMessage(reply.toObject(), { branch: replyBranch }) });
  const summary = serializeChat(chat, user);
  delete summary.isOwner; // differs per person; each app knows its own
  emit(await memberRooms(chatId), 'chat:updated', { chat: summary });
}

// ---------------------------------------------------------------------------------------------
// Group rooms

// Who is viewing the chat right now (one entry per person, however many devices).
async function publishPresence(chatId) {
  if (!io) return;
  const sockets = await io.in(chatRoom(chatId)).fetchSockets();
  const people = new Map();
  for (const s of sockets) people.set(s.data.userId, { id: s.data.userId, name: s.data.name });
  emit([chatRoom(chatId)], 'room:presence', { chatId: String(chatId), people: [...people.values()] });
}

// Phase O (admin room monitor): how many people are viewing each chat now.
export async function onlineIn(chatIds) {
  const out = new Map();
  if (!io) return out;
  for (const id of chatIds) {
    const sockets = await io.in(chatRoom(id)).fetchSockets();
    out.set(String(id), new Set(sockets.map((s) => s.data.userId)).size);
  }
  return out;
}

// Someone joined or left: everyone in the room (and their sidebars) hears about it.
export async function publishRoomUpdate(user, chatId, change) {
  emit([chatRoom(chatId), ...(await memberRooms(chatId))], 'room:updated', { chatId: String(chatId), ...change });
}

// People removed from a room (or the whole room closed): their open connections stop receiving
// the chat at once, and they are told so.
export async function removeFromChat(userIds, chatId) {
  if (!io || !userIds.length) return;
  const rooms = userIds.map(String).map(userRoom);
  io.in(rooms).socketsLeave(chatRoom(chatId));
  emit(rooms, 'room:removed', { chatId: String(chatId) });
  await publishPresence(chatId);
}

// An admin disabled the account: close every open connection of that person now.
// Phase L: devices signed out from Settings → Security lose their live connection at once.
export function disconnectSessions(jtis = []) {
  if (!io || !jtis.length) return;
  const set = new Set(jtis);
  for (const socket of io.sockets.sockets.values()) if (set.has(socket.data?.jti)) socket.disconnect(true);
}

export function disconnectUser(userId) {
  io?.in(userRoom(String(userId))).disconnectSockets(true);
}

// A vote in a poll: everyone viewing the chat sees the new counts (their own pick stays theirs).
export function publishPoll({ chatId, poll }) {
  const { mine, ...counts } = poll;
  emit([chatRoom(chatId)], 'poll:updated', { chatId, poll: counts });
}

// Phase I: a message delivered later (a reminder) appears live in the open chat.
export function publishMessage(chatId, message) {
  emit([chatRoom(chatId)], 'message:new', { chatId, message: serializeMessage(message) });
}

// Phase J: the room's rules changed: every member's app updates its chat (room bar, labels).
export async function publishChatUpdated(user, chatId) {
  const chat = await Conversation.findById(chatId).populate('persona', 'name emoji');
  if (!chat) return;
  const summary = serializeChat(chat, user);
  delete summary.isOwner;
  emit(await memberRooms(chatId), 'chat:updated', { chat: summary });
}

// Phase J: the room's shared to-do list changed.
export function publishRoomTodos(chatId, todos) {
  emit([chatRoom(chatId)], 'room:todos', { chatId, todos });
}

// Phase V: a room game changed: everyone viewing the chat sees it (secrets are never in it).
export function publishGame(chatId, game) {
  emit([chatRoom(chatId)], 'room:game', { chatId, game });
}

// Someone reacted: everyone viewing the chat sees the new counts (their own picks stay theirs).
export function publishReactions({ chatId, messageId, reactions }) {
  emit([chatRoom(chatId)], 'message:reactions', { chatId, messageId, reactions });
}

// Maintenance mode switched on: close every live connection except admins'.
export async function disconnectNonAdmins() {
  if (!io) return;
  for (const socket of await io.fetchSockets()) if (socket.data.role !== 'admin') socket.disconnect(true);
}

const SOCKET_FEATURES = { 'message:send': 'chat_message', 'message:regenerate': 'regenerate', 'message:edit': 'edit_question' };

// Someone switched versions: the others viewing the chat reload it (the choice is shared).
export function publishBranch(user, view) {
  const chatId = view.chat.id;
  const activeLeaf = view.messages.at(-1)?.id ?? null;
  emit([chatRoom(chatId)], 'chat:branch', { chatId, activeLeaf, by: { id: String(user._id), name: user.name } });
}

function errorBody(err) {
  if (err instanceof HttpError) {
    const body = { code: err.code, message: err.message };
    if (err.details) body.details = err.details;
    return body;
  }
  console.error(err);
  return { code: 'internal', message: 'Something went wrong on our side' };
}

// Per-person burst limit for AI actions over the socket (same allowance as the REST limiter).
const recent = new Map();
function withinRate(userId) {
  const now = Date.now();
  const times = (recent.get(userId) ?? []).filter((t) => now - t < 60_000);
  if (times.length >= config.rateLimit.aiPerMinute) {
    recent.set(userId, times);
    return false;
  }
  times.push(now);
  recent.set(userId, times);
  return true;
}

// Wraps a handler: validates the payload, re-checks the login (a logout or a disabled account
// takes effect at once, even on an open connection) and answers the acknowledgement exactly once.
function on(socket, event, schema, handler) {
  socket.on(event, async (payload, ack) => {
    let answered = false;
    const reply = (body) => {
      if (answered || typeof ack !== 'function') return;
      answered = true;
      ack(body);
    };
    const parsed = schema.safeParse(payload ?? {});
    if (!parsed.success) {
      const details = parsed.error.issues.map((i) => ({ field: i.path.join('.') || 'payload', message: i.message }));
      return reply({ ok: false, error: { code: 'validation_failed', message: 'Some fields are missing or invalid', details } });
    }
    try {
      const { user } = await verifyToken(socket.data.token);
      await assertNotMaintenance(user);
      if (SOCKET_FEATURES[event]) trackFeature(user, SOCKET_FEATURES[event]);
      await handler(user, parsed.data, reply);
    } catch (err) {
      reply({ ok: false, error: errorBody(err) });
    }
  });
}

function register(socket) {
  on(socket, 'chat:join', chatRef, async (user, { chatId }, reply) => {
    await loadChat(user, chatId);
    socket.join(chatRoom(chatId));
    reply({ ok: true, replying: isReplying(chatId) });
    await publishPresence(chatId);
  });

  on(socket, 'chat:leave', chatRef, async (_user, { chatId }, reply) => {
    socket.leave(chatRoom(chatId));
    reply({ ok: true });
    await publishPresence(chatId);
  });

  // Closing the app: update "who's here" in every chat this connection was viewing.
  socket.on('disconnecting', () => {
    const chats = [...socket.rooms].filter((r) => r.startsWith('chat:')).map((r) => r.slice(5));
    setImmediate(() => chats.forEach((id) => publishPresence(id).catch(() => {})));
  });

  on(socket, 'message:send', sendPayload, async (user, { chatId, content, attachments, imageIds, webSearch, anonymous }, reply) => {
    if (!withinRate(String(user._id))) throw new HttpError(429, 'rate_limited', 'Slow down a little: too many messages in a minute.');
    await loadChat(user, chatId);
    socket.join(chatRoom(chatId));
    // The question is acknowledged as soon as it is saved; the answer then streams as events.
    const result = await sendMessage(user, chatId, content, streamTo(user, chatId, {
      onUserMessage: (m) => reply({ ok: true, messageId: String(m._id) }),
    }), { attachments, imageIds, webSearch, anonymous });
    // Phase J: posted without an AI reply (room rules): tell the sender why, update sidebars.
    if (result.reply) await publishReplyDone(user, result);
    else {
      socket.emit('room:skipped', { chatId: String(chatId), why: result.skipped });
      const summary = serializeChat(result.chat, user);
      delete summary.isOwner;
      emit(await memberRooms(chatId), 'chat:updated', { chat: summary });
    }
  });

  on(socket, 'message:regenerate', regeneratePayload, async (user, { chatId, messageId, style, level }, reply) => {
    if ((style || level) && !(await isEnabled(user, 'rewrite'))) throw new HttpError(403, 'feature_off', 'This feature is not available right now');
    if (!withinRate(String(user._id))) throw new HttpError(429, 'rate_limited', 'Slow down a little: too many messages in a minute.');
    await loadChat(user, chatId);
    socket.join(chatRoom(chatId));
    const result = await regenerateReply(user, chatId, messageId, streamTo(user, chatId, {
      onReplyStart: (r) => reply({ ok: true, messageId: String(r._id) }),
    }), { style, level });
    await publishReplyDone(user, result);
  });

  on(socket, 'message:edit', editPayload, async (user, { chatId, messageId, content }, reply) => {
    if (!withinRate(String(user._id))) throw new HttpError(429, 'rate_limited', 'Slow down a little: too many messages in a minute.');
    await loadChat(user, chatId);
    socket.join(chatRoom(chatId));
    const result = await editMessage(user, chatId, messageId, content, streamTo(user, chatId, {
      onUserMessage: (m) => reply({ ok: true, messageId: String(m._id) }),
    }));
    await publishReplyDone(user, result);
  });

  on(socket, 'chat:branch', branchPayload, async (user, { chatId, messageId, index }, reply) => {
    const view = await switchBranch(user, chatId, { messageId, index });
    socket.join(chatRoom(chatId));
    reply({ ok: true, ...view });
    publishBranch(user, view);
  });

  on(socket, 'reply:stop', chatRef, async (user, { chatId }, reply) => {
    reply({ ok: true, stopped: await stopReply(user, chatId) });
  });

  // Typing is relayed only to people already viewing the chat (joining checked their access).
  socket.on('typing', (payload) => {
    const parsed = typingPayload.safeParse(payload ?? {});
    if (!parsed.success) return;
    const room = chatRoom(parsed.data.chatId);
    if (!socket.rooms.has(room)) return;
    socket.to(room).emit('typing', {
      chatId: parsed.data.chatId,
      user: { id: socket.data.userId, name: socket.data.name },
      typing: parsed.data.typing,
    });
  });
}

export function attachRealtime(server) {
  io = new Server(server, { cors: { origin: config.clientOrigins }, serveClient: false });

  // Only signed-in people connect: the app sends its login token in the handshake.
  io.use(async (socket, next) => {
    const token = socket.handshake.auth?.token;
    const fail = (code, message) => next(Object.assign(new Error(message), { data: { code } }));
    if (typeof token !== 'string' || !token) return fail('auth_required', 'Please log in to continue');
    try {
      const { user, claims } = await verifyToken(token);
      await assertNotMaintenance(user);
      socket.data = { userId: String(user._id), name: user.name, role: user.role, token, jti: claims.jti };
      next();
    } catch (err) {
      fail(err.code ?? 'invalid_token', err.message ?? 'Please log in again');
    }
  });

  io.on('connection', (socket) => {
    socket.join(userRoom(socket.data.userId));
    register(socket);
  });

  unsubscribers.push(
    onTitle(async ({ chatId, title }) => {
      emit([chatRoom(chatId), ...(await memberRooms(chatId))], 'chat:title', { chatId, title });
    }),
    onSuggestions(({ chatId, messageId, suggestions }) => {
      emit([chatRoom(chatId)], 'reply:suggestions', { chatId, messageId, suggestions });
    }),
    // "Memory updated": only to the person it is about, on all their devices.
    onMemories(({ userId, memories }) => {
      emit([userRoom(userId)], 'memory:added', { memories });
    }),
    // An uploaded PDF finished: ready to ask about, or failed (with the reason).
    onDocument(({ userId, document }) => {
      emit([userRoom(userId)], 'document:updated', { document });
    }),
    // A new notification: to every open tab of that person.
    onNotification(({ userId, notification }) => {
      emit([userRoom(userId)], 'notification:new', { notification });
    }),
  );
  return io;
}

export async function closeRealtime() {
  while (unsubscribers.length) unsubscribers.pop()();
  if (io) await io.close();
  io = null;
  recent.clear();
}
