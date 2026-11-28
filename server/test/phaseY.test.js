// Phase Y: the browser extension's endpoint, POST /api/v1/page (personal API key).
import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer } from './helpers.js';
import { backgroundKind, extrasResponse, fakeGemini, replyEvents, sseResponse } from './fakeGemini.js';
import { __setGeminiFetch } from '../src/ai/gemini.js';
import { flushBackground } from '../src/services/background.js';
import { Conversation, Message, Usage, User } from '../src/models/index.js';

let t;
before(async () => { t = await startTestServer(); });
after(() => t.stop());
afterEach(async () => { await flushBackground(); __setGeminiFetch(null, null); });

let seq = 0;
const signUp = async (name = 'Asha') => {
  const r = (await t.api('POST', '/api/auth/register', { body: { name, email: `py${++seq}@example.com`, password: 'correct horse 1' } })).body;
  return { ...r, id: (await User.findOne({ email: r.user.email }))._id };
};
const keyFor = async (me) => {
  const k = (await t.api('POST', '/api/developer/keys', { token: me.token, body: { name: 'Browser extension' } })).body.key.key;
  return { authorization: `Bearer ${k}` };
};
const replies = (text) => {
  const g = fakeGemini((c) => (backgroundKind(c) ? extrasResponse() : sseResponse(replyEvents(text))));
  __setGeminiFetch(g.fn, async () => {});
  return g;
};
const promptOf = (call) => JSON.stringify(call.body);
const used = async (id) => (await Usage.find({ user: id }).lean()).reduce((n, u) => n + u.messages, 0);
const PAGE = { url: 'https://example.com/notice', title: 'Exam notice', text: 'The physics exam is on 12 March at 10:30 am in Hall B.' };

test('ask about a page: the page goes in as an attachment of a new chat, follow-ups continue it', async () => {
  const me = await signUp();
  const key = await keyFor(me);
  const g = replies('The exam is on 12 March.');
  const r = await t.api('POST', '/api/v1/page', { headers: key, body: { ...PAGE, question: 'When is the exam?' } });
  assert.equal(r.status, 200);
  assert.equal(r.body.reply.content, 'The exam is on 12 March.');
  assert.match(r.body.openUrl, new RegExp(`/\\?chat=${r.body.chatId}$`));
  const answerCall = g.calls.find((c) => !backgroundKind(c));
  assert.ok(promptOf(answerCall).includes('Hall B'));
  assert.ok(promptOf(answerCall).includes('https://example.com/notice'));

  const chat = await Conversation.findById(r.body.chatId).lean();
  assert.equal(String(chat.owner), String(me.id));
  assert.equal(chat.title, 'About: Exam notice');
  const q = await Message.findOne({ conversation: chat._id, role: 'user' }).lean();
  assert.equal(q.attachments[0].name, 'Exam notice');

  // A follow-up in the same chat sees the page again (attachments stay in the history).
  const g2 = replies('Hall B.');
  const f = await t.api('POST', '/api/v1/page', { headers: key, body: { ...PAGE, question: 'Which hall?', chatId: r.body.chatId } });
  assert.equal(f.body.reply.content, 'Hall B.');
  assert.ok(promptOf(g2.calls.find((c) => !backgroundKind(c))).includes('Hall B'));
  assert.equal(await Message.countDocuments({ conversation: chat._id }), 4);
  assert.equal(await used(me.id), 2);
  // It shows up in the person's chat list like any chat.
  assert.equal((await t.api('GET', '/api/chats', { token: me.token })).body.chats[0].id, r.body.chatId);
});

test('a selection is quoted in the question; only web pages; empty pages and other people\'s chats are refused', async () => {
  const me = await signUp('Ravi');
  const key = await keyFor(me);
  const g = replies('It means the exam hall.');
  const r = await t.api('POST', '/api/v1/page', { headers: key, body: { ...PAGE, selection: 'Hall B', question: 'What is this?' } });
  assert.equal(r.status, 200);
  const q = await Message.findOne({ conversation: r.body.chatId, role: 'user' }).lean();
  assert.match(q.content, /^About this part of the page:\n"Hall B"\n\nWhat is this\?$/);
  assert.ok(promptOf(g.calls.find((c) => !backgroundKind(c))).includes('Hall B'));

  assert.equal((await t.api('POST', '/api/v1/page', { headers: key, body: { ...PAGE, url: 'file:///C:/secret.txt', question: 'Hi' } })).status, 400);
  assert.equal((await t.api('POST', '/api/v1/page', { headers: key, body: { ...PAGE, url: 'chrome://settings', question: 'Hi' } })).status, 400);
  const empty = await t.api('POST', '/api/v1/page', { headers: key, body: { ...PAGE, text: '   ', question: 'Hi' } });
  assert.equal(empty.body.error.code, 'empty_page');

  const other = await signUp('Mita');
  const theirs = (await t.api('POST', '/api/chats', { token: other.token, body: {} })).body.chat;
  assert.equal((await t.api('POST', '/api/v1/page', { headers: key, body: { ...PAGE, question: 'Hi', chatId: theirs.id } })).status, 404);
  // Without a key: refused.
  assert.equal((await t.api('POST', '/api/v1/page', { body: { ...PAGE, question: 'Hi' } })).status, 401);
});
