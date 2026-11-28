import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer } from './helpers.js';
import { Conversation, Feedback, Message, Persona } from '../src/models/index.js';

let t;
before(async () => { t = await startTestServer(); });
after(() => t.stop());

let seq = 0;
const signUp = async (name = 'Asha') => {
  const res = await t.api('POST', '/api/auth/register', { body: { name, email: `chat${++seq}@example.com`, password: 'correct horse 1' } });
  assert.equal(res.status, 201);
  return res.body;
};
const newChat = async (token, body = {}) => {
  const res = await t.api('POST', '/api/chats', { token, body });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.chat;
};

test('a new chat has sensible defaults, and uses my default persona unless told otherwise', async () => {
  const { token, user } = await signUp();
  const chat = await newChat(token);
  assert.equal(chat.title, 'New chat');
  assert.equal(chat.titleSource, 'auto');
  assert.equal(chat.category, 'general');
  assert.equal(chat.persona, null);
  assert.equal(chat.isOwner, true);
  assert.equal(chat.messageCount, 0);

  const coach = await Persona.create({ owner: user.id, name: 'Coach', emoji: '🏋️' });
  await t.api('PATCH', '/api/me/settings', { token, body: { defaultPersona: String(coach._id) } });
  const withDefault = await newChat(token);
  assert.deepEqual(withDefault.persona, { id: String(coach._id), name: 'Coach', emoji: '🏋️' });
  const without = await newChat(token, { personaId: null });
  assert.equal(without.persona, null);

  const titled = await newChat(token, { title: 'DSA revision', category: 'study', tags: [' Exam ', 'exam', 'DSA'] });
  assert.equal(titled.titleSource, 'user');
  assert.equal(titled.category, 'study');
  assert.deepEqual(titled.tags, ['exam', 'dsa']);
});

test('someone else\'s persona cannot be used', async () => {
  const a = await signUp();
  const b = await signUp('Ravi');
  const theirs = await Persona.create({ owner: b.user.id, name: 'Secret' });
  const res = await t.api('POST', '/api/chats', { token: a.token, body: { personaId: String(theirs._id) } });
  assert.equal(res.status, 404);
  assert.equal(res.body.error.code, 'unknown_persona');
});

test('the list shows pinned chats first, then the most recent, and hides archived ones', async () => {
  const { token } = await signUp();
  const old = await newChat(token, { title: 'Old', category: 'casual', tags: ['fun'] });
  const mid = await newChat(token, { title: 'Middle' });
  const recent = await newChat(token, { title: 'Recent', category: 'study' });
  const gone = await newChat(token, { title: 'Archived one' });
  await Conversation.updateOne({ _id: old.id }, { lastMessageAt: new Date('2026-01-01') });
  await Conversation.updateOne({ _id: mid.id }, { lastMessageAt: new Date('2026-06-01') });
  await t.api('PATCH', `/api/chats/${old.id}`, { token, body: { pinned: true } });
  await t.api('PATCH', `/api/chats/${gone.id}`, { token, body: { archived: true } });

  const list = await t.api('GET', '/api/chats', { token });
  assert.equal(list.status, 200);
  assert.deepEqual(list.body.chats.map((c) => c.title), ['Old', 'Recent', 'Middle']);
  assert.equal(list.body.chats[0].pinned, true);
  assert.equal(list.body.total, 3);

  const archived = await t.api('GET', '/api/chats?archived=true', { token });
  assert.deepEqual(archived.body.chats.map((c) => c.title), ['Archived one']);
  assert.deepEqual((await t.api('GET', '/api/chats?pinned=true', { token })).body.chats.map((c) => c.title), ['Old']);
  assert.deepEqual((await t.api('GET', '/api/chats?category=study', { token })).body.chats.map((c) => c.id), [recent.id]);
  assert.deepEqual((await t.api('GET', '/api/chats?tag=FUN', { token })).body.chats.map((c) => c.id), [old.id]);
  assert.deepEqual((await t.api('GET', '/api/chats?q=midd', { token })).body.chats.map((c) => c.id), [mid.id]);
  // Regex characters in the title search are taken literally.
  assert.equal((await t.api('GET', '/api/chats?q=(.*', { token })).status, 200);

  const page = await t.api('GET', '/api/chats?limit=2&page=2', { token });
  assert.deepEqual(page.body.chats.map((c) => c.title), ['Middle']);
  assert.equal(page.body.pages, 2);

  // Unarchive brings it back.
  await t.api('PATCH', `/api/chats/${gone.id}`, { token, body: { archived: false } });
  assert.equal((await t.api('GET', '/api/chats', { token })).body.total, 4);
});

test('renaming marks the title as mine; bad changes are refused', async () => {
  const { token } = await signUp();
  const chat = await newChat(token);
  const res = await t.api('PATCH', `/api/chats/${chat.id}`, { token, body: { title: '  Trip to Darjeeling ', tags: ['travel'] } });
  assert.equal(res.status, 200);
  assert.equal(res.body.chat.title, 'Trip to Darjeeling');
  assert.equal(res.body.chat.titleSource, 'user');
  assert.deepEqual(res.body.chat.tags, ['travel']);
  for (const body of [{}, { title: '' }, { category: 'gossip' }, { tags: Array(11).fill('x').map((x, i) => x + i) }, { colour: 'red' }]) {
    assert.equal((await t.api('PATCH', `/api/chats/${chat.id}`, { token, body })).status, 400, JSON.stringify(body));
  }
  assert.equal((await t.api('GET', '/api/chats/not-an-id', { token })).status, 400);
});

test('other people cannot see or change my chats; room members can read but not change', async () => {
  const owner = await signUp();
  const stranger = await signUp('Stranger');
  const member = await signUp('Member');
  const chat = await newChat(owner.token, { title: 'Private' });

  for (const [method, body] of [['GET'], ['PATCH', { title: 'x' }], ['DELETE']]) {
    const res = await t.api(method, `/api/chats/${chat.id}`, { token: stranger.token, body });
    assert.equal(res.status, 404, method);
  }
  assert.equal((await t.api('GET', '/api/chats', { token: stranger.token })).body.total, 0);

  await Conversation.updateOne({ _id: chat.id }, { $set: { 'room.enabled': true, 'room.members': [{ user: member.user.id }] } });
  const seen = await t.api('GET', `/api/chats/${chat.id}`, { token: member.token });
  assert.equal(seen.status, 200);
  assert.equal(seen.body.chat.isOwner, false);
  assert.equal(seen.body.chat.room.memberCount, 1);
  assert.equal((await t.api('GET', '/api/chats', { token: member.token })).body.chats[0].id, chat.id);
  const change = await t.api('PATCH', `/api/chats/${chat.id}`, { token: member.token, body: { title: 'Mine now' } });
  assert.equal(change.status, 403);
  assert.equal(change.body.error.code, 'owner_only');
});

test('a chat opens on its active branch, with branch positions and my ratings', async () => {
  const { token, user } = await signUp();
  const chat = await newChat(token);
  const q1 = await Message.create({ conversation: chat.id, role: 'user', author: user.id, content: 'First question' });
  const a1 = await Message.create({ conversation: chat.id, parent: q1._id, role: 'assistant', content: 'First answer' });
  // An edited version of the first question, with its own answer: the active branch.
  const q1b = await Message.create({ conversation: chat.id, role: 'user', author: user.id, content: 'First question, edited' });
  const a1b = await Message.create({ conversation: chat.id, parent: q1b._id, role: 'assistant', content: 'Answer to the edit' });
  await Conversation.updateOne({ _id: chat.id }, { activeLeaf: a1b._id });
  await Feedback.create({ message: a1b._id, conversation: chat.id, user: user.id, rating: 'up' });

  const res = await t.api('GET', `/api/chats/${chat.id}`, { token });
  assert.equal(res.status, 200);
  const msgs = res.body.messages;
  assert.deepEqual(msgs.map((m) => m.content), ['First question, edited', 'Answer to the edit']);
  assert.deepEqual(msgs[0].branch, { index: 1, count: 2 });
  assert.deepEqual(msgs[1].branch, { index: 0, count: 1 });
  assert.equal(msgs[0].author.name, 'Asha');
  assert.equal(msgs[1].myRating, 'up');

  await Conversation.updateOne({ _id: chat.id }, { activeLeaf: a1._id });
  const other = await t.api('GET', `/api/chats/${chat.id}`, { token });
  assert.deepEqual(other.body.messages.map((m) => m.content), ['First question', 'First answer']);
  assert.deepEqual(other.body.messages[0].branch, { index: 0, count: 2 });
});

test('replies can be rated, re-rated and un-rated; questions cannot be rated', async () => {
  const { token, user } = await signUp();
  const chat = await newChat(token);
  const q = await Message.create({ conversation: chat.id, role: 'user', author: user.id, content: 'Hi' });
  const a = await Message.create({ conversation: chat.id, parent: q._id, role: 'assistant', content: 'Hello!' });
  const url = `/api/chats/${chat.id}/messages/${a._id}/feedback`;

  let res = await t.api('PUT', url, { token, body: { rating: 'down', comment: '  Too short ' } });
  assert.equal(res.status, 200);
  assert.deepEqual([res.body.feedback.rating, res.body.feedback.comment], ['down', 'Too short']);
  res = await t.api('PUT', url, { token, body: { rating: 'up' } });
  assert.equal(res.body.feedback.rating, 'up');
  assert.equal(await Feedback.countDocuments({ message: a._id }), 1);

  assert.equal((await t.api('DELETE', url, { token })).status, 204);
  assert.equal(await Feedback.countDocuments({ message: a._id }), 0);

  const onQuestion = await t.api('PUT', `/api/chats/${chat.id}/messages/${q._id}/feedback`, { token, body: { rating: 'up' } });
  assert.equal(onQuestion.status, 400);
  assert.equal(onQuestion.body.error.code, 'not_a_reply');
  assert.equal((await t.api('PUT', url, { token, body: { rating: 'meh' } })).status, 400);
  const elsewhere = await newChat(token);
  assert.equal((await t.api('PUT', `/api/chats/${elsewhere.id}/messages/${a._id}/feedback`, { token, body: { rating: 'up' } })).status, 404);
});

test('search finds whole words, parts of words and titles, only in my chats', async () => {
  const me = await signUp();
  const other = await signUp('Other');
  const bio = await newChat(me.token, { title: 'Biology homework' });
  const cooking = await newChat(me.token, { title: 'Dinner ideas' });
  await Message.create({ conversation: bio.id, role: 'user', content: 'Explain photosynthesis in simple words' });
  await Message.create({ conversation: bio.id, role: 'assistant', content: 'Photosynthesis is how plants make food from sunlight, water and carbon dioxide.' });
  await Message.create({ conversation: cooking.id, role: 'user', content: 'Recipe for dal makhani' });
  const theirs = await newChat(other.token, { title: 'Their biology' });
  await Message.create({ conversation: theirs.id, role: 'user', content: 'photosynthesis secrets' });

  const words = await t.api('GET', '/api/chats/search?q=photosynthesis', { token: me.token });
  assert.equal(words.status, 200);
  assert.equal(words.body.mode, 'words');
  assert.equal(words.body.messages.length, 2);
  assert.ok(words.body.messages.every((h) => h.chat.id === bio.id && h.chat.title === 'Biology homework'));
  assert.match(words.body.messages[0].message.snippet, /hotosynthesis/);

  const partial = await t.api('GET', '/api/chats/search?q=makha', { token: me.token });
  assert.equal(partial.body.mode, 'partial');
  assert.deepEqual(partial.body.messages.map((h) => h.chat.id), [cooking.id]);

  const titles = await t.api('GET', '/api/chats/search?q=biology', { token: me.token });
  assert.deepEqual(titles.body.chats.map((c) => c.title), ['Biology homework']);

  assert.equal((await t.api('GET', '/api/chats/search?q=x', { token: me.token })).status, 400);
});

test('tags are listed with how many chats use them', async () => {
  const { token } = await signUp();
  await newChat(token, { tags: ['exam', 'dsa'] });
  await newChat(token, { tags: ['exam'] });
  const res = await t.api('GET', '/api/chats/tags', { token });
  assert.deepEqual(res.body.tags, [{ tag: 'exam', count: 2 }, { tag: 'dsa', count: 1 }]);
});

test('deleting a chat removes its messages and ratings', async () => {
  const { token, user } = await signUp();
  const chat = await newChat(token);
  const q = await Message.create({ conversation: chat.id, role: 'user', author: user.id, content: 'Hi' });
  const a = await Message.create({ conversation: chat.id, parent: q._id, role: 'assistant', content: 'Hello' });
  await Feedback.create({ message: a._id, conversation: chat.id, user: user.id, rating: 'up' });
  const res = await t.api('DELETE', `/api/chats/${chat.id}?forever=true`, { token });
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.deleted, { messages: 2, trashed: false });
  assert.equal(await Conversation.exists({ _id: chat.id }), null);
  assert.equal(await Message.countDocuments({ conversation: chat.id }), 0);
  assert.equal(await Feedback.countDocuments({ conversation: chat.id }), 0);
  assert.equal((await t.api('GET', `/api/chats/${chat.id}`, { token })).status, 404);
});
