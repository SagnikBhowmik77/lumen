import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { io as connect } from 'socket.io-client';
import { startTestServer } from './helpers.js';
import { afterWants, backgroundKind, extrasResponse, fakeGemini, replyEvents, sseResponse } from './fakeGemini.js';
import { __setGeminiFetch } from '../src/ai/gemini.js';
import { config } from '../src/config.js';
import { flushBackground } from '../src/services/background.js';
import { Conversation, Memory } from '../src/models/index.js';

let t;
const sockets = [];
before(async () => { t = await startTestServer(); });
after(() => t.stop());
afterEach(async () => {
  while (sockets.length) sockets.pop().close();
  await flushBackground();
  __setGeminiFetch(null, null);
});

let fake;
const use = (answer = 'Hello, everyone!') => {
  fake = fakeGemini((call) => (backgroundKind(call) ? extrasResponse() : sseResponse(replyEvents(answer))));
  __setGeminiFetch(fake.fn, async () => {});
};
const chatCalls = () => fake.calls.filter((c) => !backgroundKind(c));

let seq = 0;
const signUp = async (name) => (await t.api('POST', '/api/auth/register', { body: { name, email: `room${++seq}@example.com`, password: 'correct horse 1' } })).body;
const newChat = async (token, title = 'Trip planning') => (await t.api('POST', '/api/chats', { token, body: { title } })).body.chat;
const invite = async (token, chatId) => (await t.api('POST', `/api/chats/${chatId}/room/invite`, { token })).body;
const join = (token, code) => t.api('POST', `/api/rooms/join/${code}`, { token });

const open = (token) => new Promise((resolve, reject) => {
  const s = connect(t.base, { auth: { token }, transports: ['websocket'], reconnection: false, forceNew: true });
  sockets.push(s);
  s.once('connect', () => resolve(s));
  s.once('connect_error', reject);
});
const ask = (s, event, payload) => new Promise((resolve) => s.emit(event, payload, resolve));
const next = (s, event, pred = () => true, ms = 3000) => new Promise((resolve, reject) => {
  const timer = setTimeout(() => { s.off(event, h); reject(new Error(`timed out waiting for ${event}`)); }, ms);
  function h(p) { if (pred(p)) { clearTimeout(timer); s.off(event, h); resolve(p); } }
  s.on(event, h);
});

test('the owner makes an invite link; others preview it and join', async () => {
  const owner = await signUp('Asha');
  const ravi = await signUp('Ravi');
  const chat = await newChat(owner.token);
  const inv = await invite(owner.token, chat.id);
  assert.match(inv.token, /^[A-Za-z0-9_-]{32}$/);
  assert.equal(inv.url, `${config.appUrl}/join/${inv.token}`);
  assert.equal(inv.room.enabled, true);
  assert.equal(inv.room.inviteActive, true);
  // Only a hash is stored.
  const stored = await Conversation.findById(chat.id);
  assert.notEqual(stored.room.inviteTokenHash, inv.token);
  assert.equal(stored.room.inviteTokenHash.length, 64);

  const preview = await t.api('GET', `/api/rooms/invite/${inv.token}`, { token: ravi.token });
  assert.deepEqual(preview.body, { chat: { id: chat.id, title: 'Trip planning', owner: 'Asha', memberCount: 0 }, alreadyIn: false, full: false });
  const joined = await join(ravi.token, inv.token);
  assert.equal(joined.status, 201);
  assert.deepEqual(joined.body, { chatId: chat.id, joined: true });
  // Joining again, or the owner "joining", changes nothing.
  assert.deepEqual((await join(ravi.token, inv.token)).body, { chatId: chat.id, joined: false });
  assert.deepEqual((await join(owner.token, inv.token)).body, { chatId: chat.id, joined: false });

  const room = (await t.api('GET', `/api/chats/${chat.id}/room`, { token: ravi.token })).body.room;
  assert.deepEqual(room.owner, { id: owner.user.id, name: 'Asha', statusLine: '', avatarUrl: null });
  assert.deepEqual(room.members.map((m) => m.name), ['Ravi']);
  assert.equal(room.isOwner, false);
  assert.equal(room.inviteActive, undefined, 'members do not learn about the link');
  const list = await t.api('GET', '/api/chats', { token: ravi.token });
  assert.deepEqual(list.body.chats.map((c) => [c.title, c.isOwner]), [['Trip planning', false]]);
});

test('only the owner manages the link; a new or revoked link ends the old one', async () => {
  const owner = await signUp('Asha');
  const ravi = await signUp('Ravi');
  const meera = await signUp('Meera');
  const chat = await newChat(owner.token);
  const first = await invite(owner.token, chat.id);
  await join(ravi.token, first.token);
  assert.equal((await t.api('POST', `/api/chats/${chat.id}/room/invite`, { token: ravi.token })).status, 403);
  assert.equal((await t.api('POST', `/api/chats/${chat.id}/room/invite`, { token: meera.token })).status, 404);

  const second = await invite(owner.token, chat.id);
  assert.notEqual(second.token, first.token);
  const old = await join(meera.token, first.token);
  assert.equal(old.status, 404);
  assert.equal(old.body.error.code, 'invite_invalid');
  assert.equal((await t.api('DELETE', `/api/chats/${chat.id}/room/invite`, { token: owner.token })).body.room.inviteActive, false);
  assert.equal((await join(meera.token, second.token)).status, 404);
  assert.equal((await t.api('GET', '/api/rooms/invite/not-a-real-token-at-all-123', { token: meera.token })).status, 404);
  assert.equal((await t.api('GET', '/api/rooms/invite/bad!', { token: meera.token })).status, 400);
  // Ravi, already in, keeps access.
  assert.equal((await t.api('GET', `/api/chats/${chat.id}`, { token: ravi.token })).status, 200);
});

test('a room holds a limited number of people', async () => {
  const owner = await signUp('Asha');
  const chat = await newChat(owner.token);
  const inv = await invite(owner.token, chat.id);
  const saved = config.rooms.maxMembers;
  config.rooms.maxMembers = 2;
  try {
    for (const name of ['A1', 'A2']) assert.equal((await join((await signUp(name)).token, inv.token)).status, 201);
    const late = await signUp('Late');
    assert.equal((await t.api('GET', `/api/rooms/invite/${inv.token}`, { token: late.token })).body.full, true);
    const res = await join(late.token, inv.token);
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'room_full');
  } finally {
    config.rooms.maxMembers = saved;
  }
});

test('members leave, the owner removes people or closes the room, and access ends at once', async () => {
  const owner = await signUp('Asha');
  const ravi = await signUp('Ravi');
  const meera = await signUp('Meera');
  const chat = await newChat(owner.token);
  const inv = await invite(owner.token, chat.id);
  await join(ravi.token, inv.token);
  await join(meera.token, inv.token);

  const kick = (token, userId) => t.api('DELETE', `/api/chats/${chat.id}/room/members/${userId}`, { token });
  assert.equal((await kick(ravi.token, meera.user.id)).status, 403);
  assert.equal((await kick(owner.token, owner.user.id)).body.error.code, 'owner_cannot_leave');
  assert.deepEqual((await kick(ravi.token, ravi.user.id)).body, { removed: true });
  assert.equal((await t.api('GET', `/api/chats/${chat.id}`, { token: ravi.token })).status, 404);
  assert.deepEqual((await kick(owner.token, meera.user.id)).body, { removed: true });
  assert.equal((await t.api('GET', `/api/chats/${chat.id}`, { token: meera.token })).status, 404);

  // Rejoin with the still-active link, then the owner closes the room.
  await join(meera.token, inv.token);
  const closed = await t.api('DELETE', `/api/chats/${chat.id}/room`, { token: owner.token });
  assert.deepEqual(closed.body, { closed: true, removed: 1 });
  assert.equal((await t.api('GET', `/api/chats/${chat.id}`, { token: meera.token })).status, 404);
  assert.equal((await join(meera.token, inv.token)).status, 404);
  assert.equal((await t.api('GET', `/api/chats/${chat.id}`, { token: owner.token })).body.chat.room.enabled, false);
});

test('in a room the AI knows who said what, and nobody\'s private memories are used or collected', async () => {
  const owner = await signUp('Asha');
  const ravi = await signUp('Ravi');
  const chat = await newChat(owner.token);
  await join(ravi.token, (await invite(owner.token, chat.id)).token);
  await Memory.create({ user: ravi.user.id, text: 'My salary is private' });
  use();
  await t.api('POST', `/api/chats/${chat.id}/messages`, { token: owner.token, body: { content: 'Shall we go to Goa?' } });
  await flushBackground();
  use();
  await t.api('POST', `/api/chats/${chat.id}/messages`, { token: ravi.token, body: { content: 'I love beaches, I am in! Remember I hate flying.' } });
  await flushBackground();

  const call = chatCalls()[0];
  assert.deepEqual(call.body.input.map((s) => s.content[0].text), ['Asha: Shall we go to Goa?', 'Hello, everyone!', 'Ravi: I love beaches, I am in! Remember I hate flying.']);
  assert.match(call.body.system_instruction, /group chat with 2 people: Asha, Ravi/);
  assert.match(call.body.system_instruction, /latest message is from Ravi/);
  assert.doesNotMatch(call.body.system_instruction, /salary/);
  // The after-reply request asked for chips only: no memories in a room.
  const extras = fake.calls.filter((c) => backgroundKind(c));
  assert.equal(extras.length, 1);
  assert.deepEqual(afterWants(extras[0]), ['suggestions']);
  assert.equal(await Memory.countDocuments({ user: ravi.user.id }), 1);
});

test('live: joining, presence, and removal reach everyone\'s open connections', async () => {
  const owner = await signUp('Asha');
  const ravi = await signUp('Ravi');
  const chat = await newChat(owner.token);
  const a = await open(owner.token);
  await ask(a, 'chat:join', { chatId: chat.id });
  const inv = await invite(owner.token, chat.id);

  const joinedEvent = next(a, 'room:updated', (p) => p.joined);
  await join(ravi.token, inv.token);
  assert.deepEqual((await joinedEvent).joined, { id: ravi.user.id, name: 'Ravi' });

  const r = await open(ravi.token);
  const present = next(a, 'room:presence', (p) => p.people.length === 2);
  assert.equal((await ask(r, 'chat:join', { chatId: chat.id })).ok, true);
  assert.deepEqual((await present).people.map((p) => p.name).sort(), ['Asha', 'Ravi']);

  // Ravi sees the owner's question stream in.
  use('Goa it is.');
  const seen = next(r, 'reply:done');
  await t.api('POST', `/api/chats/${chat.id}/messages`, { token: owner.token, body: { content: 'Goa?' } });
  assert.equal((await seen).message.content, 'Goa it is.');

  // Removed: told at once, and no longer receives the chat.
  const removed = next(r, 'room:removed');
  const alone = next(a, 'room:presence', (p) => p.people.length === 1);
  await t.api('DELETE', `/api/chats/${chat.id}/room/members/${ravi.user.id}`, { token: owner.token });
  assert.deepEqual(await removed, { chatId: chat.id });
  await alone;
  let leaked = false;
  r.on('reply:delta', () => { leaked = true; });
  use('Private now.');
  const done = next(a, 'reply:done');
  await t.api('POST', `/api/chats/${chat.id}/messages`, { token: owner.token, body: { content: 'Just me now' } });
  await done;
  assert.equal(leaked, false);
  assert.equal((await ask(r, 'chat:join', { chatId: chat.id })).error.code, 'chat_not_found');
});
