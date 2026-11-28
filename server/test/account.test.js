import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer } from './helpers.js';
import {
  User, Persona, Conversation, Message, Feedback, Memory, Document, DocumentChunk, Usage,
} from '../src/models/index.js';

let t;
before(async () => { t = await startTestServer(); });
after(() => t.stop());

let seq = 0;
const signUp = async () => {
  const body = { name: 'Ravi', email: `ravi${++seq}@example.com`, password: 'correct horse 1' };
  const res = await t.api('POST', '/api/auth/register', { body });
  assert.equal(res.status, 201);
  return { ...res.body, password: body.password };
};

test('PATCH /api/me renames the account', async () => {
  const { token } = await signUp();
  const res = await t.api('PATCH', '/api/me', { token, body: { name: '  Ravi Kumar ' } });
  assert.equal(res.status, 200);
  assert.equal(res.body.user.name, 'Ravi Kumar');
  assert.equal((await t.api('PATCH', '/api/me', { token, body: { name: '' } })).status, 400);
});

test('settings change only the fields sent', async () => {
  const { token } = await signUp();
  let res = await t.api('PATCH', '/api/me/settings', { token, body: { botName: 'Mira', theme: 'dark', voice: { autoRead: true } } });
  assert.equal(res.status, 200);
  res = await t.api('PATCH', '/api/me/settings', { token, body: { language: 'bn', voice: { rate: 1.25 } } });
  assert.equal(res.status, 200);
  const s = res.body.user.settings;
  assert.equal(s.botName, 'Mira');
  assert.equal(s.theme, 'dark');
  assert.equal(s.language, 'bn');
  assert.equal(s.memoryEnabled, true);
  assert.deepEqual(s.voice, { autoRead: true, voiceName: '', rate: 1.25, voices: { en: '', bn: '', hi: '' }, listenLang: '', inputMode: 'tap', afterSpeech: 'review' });
});

test('settings reject bad values, unknown keys and empty updates', async () => {
  const { token } = await signUp();
  for (const body of [{ theme: 'neon' }, { language: 'xx' }, { voice: { rate: 9 } }, { botName: '' }, { colour: 'red' }, {}]) {
    const res = await t.api('PATCH', '/api/me/settings', { token, body });
    assert.equal(res.status, 400, JSON.stringify(body));
    assert.equal(res.body.error.code, 'validation_failed');
  }
});

test('default persona must be one of my own personas', async () => {
  const a = await signUp();
  const b = await signUp();
  const theirs = await Persona.create({ owner: b.user.id, name: 'Coach' });
  const mine = await Persona.create({ owner: a.user.id, name: 'Coach' });
  const bad = await t.api('PATCH', '/api/me/settings', { token: a.token, body: { defaultPersona: String(theirs._id) } });
  assert.equal(bad.status, 400);
  assert.equal(bad.body.error.code, 'unknown_persona');
  const ok = await t.api('PATCH', '/api/me/settings', { token: a.token, body: { defaultPersona: String(mine._id) } });
  assert.equal(ok.body.user.settings.defaultPersona, String(mine._id));
  const cleared = await t.api('PATCH', '/api/me/settings', { token: a.token, body: { defaultPersona: null } });
  assert.equal(cleared.body.user.settings.defaultPersona, null);
});

test('changing the password needs the current one and signs out other devices', async () => {
  const { user, token, password } = await signUp();
  const other = (await t.api('POST', '/api/auth/login', { body: { email: user.email, password } })).body.token;
  const wrong = await t.api('POST', '/api/me/password', { token, body: { currentPassword: 'not it at all', newPassword: 'brand new pass 2' } });
  assert.equal(wrong.status, 400);
  assert.equal(wrong.body.error.code, 'wrong_password');
  const same = await t.api('POST', '/api/me/password', { token, body: { currentPassword: password, newPassword: password } });
  assert.equal(same.status, 400);

  const ok = await t.api('POST', '/api/me/password', { token, body: { currentPassword: password, newPassword: 'brand new pass 2' } });
  assert.equal(ok.status, 200);
  assert.equal((await t.api('GET', '/api/me', { token: other })).status, 401);
  assert.equal((await t.api('GET', '/api/me', { token })).status, 401);
  assert.equal((await t.api('GET', '/api/me', { token: ok.body.token })).status, 200);
  assert.equal((await t.api('POST', '/api/auth/login', { body: { email: user.email, password } })).status, 401);
  assert.equal((await t.api('POST', '/api/auth/login', { body: { email: user.email, password: 'brand new pass 2' } })).status, 200);
});

test('deleting the account needs the password and removes everything that belongs to it', async () => {
  const a = await signUp();
  const b = await signUp();
  const aId = a.user.id;

  // A's own data.
  const chat = await Conversation.create({ owner: aId, title: 'Exam prep' });
  const q = await Message.create({ conversation: chat._id, role: 'user', author: aId, content: 'Explain recursion' });
  const r = await Message.create({ conversation: chat._id, parent: q._id, role: 'assistant', content: 'Recursion is...' });
  await Feedback.create({ message: r._id, conversation: chat._id, user: aId, rating: 'up' });
  await Memory.create({ user: aId, text: 'Studies CS' });
  await Persona.create({ owner: aId, name: 'Tutor' });
  const doc = await Document.create({ owner: aId, name: 'notes.pdf', size: 10 });
  await DocumentChunk.create({ document: doc._id, owner: aId, index: 0, page: 1, text: 'x' });
  await Usage.create({ user: aId, day: '2026-11-23', messages: 2 });

  // B's group room that A joined and wrote in.
  const room = await Conversation.create({ owner: b.user.id, room: { enabled: true, members: [{ user: aId }] } });
  const inRoom = await Message.create({ conversation: room._id, role: 'user', author: aId, content: 'Hi all' });
  const bChat = await Conversation.create({ owner: b.user.id });
  const bReply = await Message.create({ conversation: bChat._id, role: 'assistant', content: 'B reply' });
  await Feedback.create({ message: bReply._id, conversation: bChat._id, user: b.user.id, rating: 'down' });

  const wrong = await t.api('DELETE', '/api/me', { token: a.token, body: { password: 'not it at all', mode: 'now' } });
  assert.equal(wrong.status, 400);
  assert.ok(await User.exists({ _id: aId }));

  const res = await t.api('DELETE', '/api/me', { token: a.token, body: { password: a.password, mode: 'now' } });
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.deleted, { conversations: 1, messages: 2, memories: 1, personas: 1, documents: 1, leftRooms: 1 });

  assert.equal(await User.exists({ _id: aId }), null);
  for (const [model, filter] of [
    [Conversation, { owner: aId }], [Message, { conversation: chat._id }], [Feedback, { user: aId }],
    [Memory, { user: aId }], [Persona, { owner: aId }], [Document, { owner: aId }],
    [DocumentChunk, { owner: aId }], [Usage, { user: aId }],
  ]) {
    assert.equal(await model.countDocuments(filter), 0, model.modelName);
  }
  // B's room keeps the message but A is no longer a member or its author.
  const roomAfter = await Conversation.findById(room._id);
  assert.equal(roomAfter.room.members.length, 0);
  const kept = await Message.findById(inRoom._id);
  assert.equal(kept.content, 'Hi all');
  assert.equal(kept.author, null);
  // B's own things are untouched.
  assert.equal(await Feedback.countDocuments({ user: b.user.id }), 1);
  assert.equal((await t.api('GET', '/api/me', { token: b.token })).status, 200);
  // A's token no longer works.
  assert.equal((await t.api('GET', '/api/me', { token: a.token })).status, 401);
});
