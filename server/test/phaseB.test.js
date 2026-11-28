import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer } from './helpers.js';
import { backgroundKind, extrasResponse, fakeGemini, replyEvents, sseResponse } from './fakeGemini.js';
import { __setGeminiFetch } from '../src/ai/gemini.js';
import { flushBackground } from '../src/services/background.js';
import { __resetQuota } from '../src/services/quota.service.js';
import { cleanupTemporary } from '../src/services/chatTools.service.js';
import { Conversation, Memory, Message } from '../src/models/index.js';

let t;
before(async () => { t = await startTestServer(); });
after(() => t.stop());
afterEach(async () => { await flushBackground(); await __resetQuota(); __setGeminiFetch(null, null); });

let seq = 0;
const signUp = async (name = 'Asha') => (await t.api('POST', '/api/auth/register', { body: { name, email: `pb${++seq}@example.com`, password: 'correct horse 1' } })).body;
const promptOf = (call) => call.body.input?.at(-1)?.content?.[0]?.text ?? '';
const systemOf = (call) => call.body.system_instruction ?? '';
// Replies: "Answer N" in order; fast-model helpers answered by `helper`.
function useAi(helper = () => 'Helper answer.') {
  let n = 0;
  const fake = fakeGemini((call) => {
    if (backgroundKind(call)) return extrasResponse();
    if (call.body.model?.includes('lite') && !/^You are /.test(systemOf(call))) return sseResponse(replyEvents(helper(call)));
    return sseResponse(replyEvents(`Answer ${++n}.`));
  });
  __setGeminiFetch(fake.fn, async () => {});
  return { ...fake, chatCalls: () => fake.calls.filter((c) => /^You are /.test(systemOf(c))) };
}
const newChat = async (token, body = {}) => (await t.api('POST', '/api/chats', { token, body })).body.chat;
const send = (token, chatId, content, extra = {}) => t.api('POST', `/api/chats/${chatId}/messages`, { token, body: { content, ...extra } });

test('temporary chats: not listed or searched, no memories used or made, deleted when they expire', async () => {
  const { token, user } = await signUp();
  await t.api('POST', '/api/memories', { token, body: { text: 'Loves cricket' } });
  const fake = useAi();
  const chat = await newChat(token, { temporary: true });
  assert.equal(chat.temporary, true);
  assert.ok(new Date(chat.expiresAt) > new Date(Date.now() + 23 * 3600_000));
  await send(token, chat.id, 'My name is Asha and I live in Kolkata, remember that');
  await flushBackground();
  assert.ok(!systemOf(fake.chatCalls().at(-1)).includes('Loves cricket'));
  assert.equal(await Memory.countDocuments({ user: user.id }), 1);
  assert.equal((await t.api('GET', '/api/chats', { token })).body.chats.length, 0);
  assert.equal((await t.api('GET', '/api/chats/search?q=Kolkata', { token })).body.messages.length, 0);
  assert.equal((await t.api('GET', `/api/chats/${chat.id}`, { token })).status, 200);

  assert.equal(await cleanupTemporary(new Date(Date.now() + 25 * 3600_000)), 1);
  assert.equal(await Conversation.countDocuments({ _id: chat.id }), 0);
  assert.equal(await Message.countDocuments({ conversation: chat.id }), 0);
});

test('fork copies the conversation up to a message into a new chat of my own', async () => {
  const { token } = await signUp();
  useAi();
  const chat = await newChat(token);
  const first = await send(token, chat.id, 'One');
  await send(token, chat.id, 'Two');
  const res = await t.api('POST', `/api/chats/${chat.id}/messages/${first.body.reply.id}/fork`, { token });
  assert.equal(res.status, 201);
  assert.notEqual(res.body.chat.id, chat.id);
  assert.match(res.body.chat.title, /\(copy\)$/);
  assert.deepEqual(res.body.messages.map((m) => m.content), ['One', 'Answer 1.']);
  // The copy is independent: the original still has all four messages.
  assert.equal((await t.api('GET', `/api/chats/${chat.id}`, { token })).body.messages.length, 4);
  const stranger = await signUp('Ravi');
  assert.equal((await t.api('POST', `/api/chats/${chat.id}/messages/${first.body.reply.id}/fork`, { token: stranger.token })).status, 404);
});

test('side threads: one per message, hidden from the list, about the quoted part; merging adds a summary the AI sees later', async () => {
  const { token } = await signUp();
  const fake = useAi(() => 'They agreed photosynthesis needs light.');
  const chat = await newChat(token);
  const q = await send(token, chat.id, 'Explain photosynthesis');
  const replyId = q.body.reply.id;
  const opened = await t.api('POST', `/api/chats/${chat.id}/messages/${replyId}/thread`, { token });
  assert.equal(opened.status, 201);
  const thread = opened.body.chat;
  assert.equal(thread.threadOf.messageId, replyId);
  assert.equal((await t.api('POST', `/api/chats/${chat.id}/messages/${replyId}/thread`, { token })).body.chat.id, thread.id);
  assert.ok(!(await t.api('GET', '/api/chats', { token })).body.chats.some((c) => c.id === thread.id));
  assert.equal((await t.api('POST', `/api/chats/${thread.id}/merge`, { token })).body.error.code, 'thread_empty');

  await send(token, thread.id, 'Why is light needed?');
  assert.match(systemOf(fake.chatCalls().at(-1)), /side thread about one part of an earlier answer[\s\S]*Answer 1\./);
  assert.equal((await t.api('POST', `/api/chats/${thread.id}/messages/${replyId}/thread`, { token })).body.error.code, 'no_nested_threads');
  const merged = await t.api('POST', `/api/chats/${thread.id}/merge`, { token });
  assert.equal(merged.status, 200);
  assert.equal(merged.body.summary, 'They agreed photosynthesis needs light.');
  const view = await t.api('GET', `/api/chats/${chat.id}`, { token });
  assert.equal(view.body.messages[1].thread.summary, 'They agreed photosynthesis needs light.');
  await send(token, chat.id, 'Thanks');
  assert.match(JSON.stringify(fake.chatCalls().at(-1).body.input), /Summary of a side thread about this answer: They agreed/);
  // Deleting the main chat removes its threads too.
  await t.api('DELETE', `/api/chats/${chat.id}?forever=true`, { token });
  assert.equal(await Conversation.countDocuments({ _id: thread.id }), 0);
});

test('pins, reactions, bookmarks and versions', async () => {
  const { token } = await signUp();
  useAi();
  const chat = await newChat(token);
  const q = await send(token, chat.id, 'Hello');
  const replyId = q.body.reply.id;

  let res = await t.api('PUT', `/api/chats/${chat.id}/pins/${replyId}`, { token });
  assert.deepEqual(res.body.pins.map((p) => [p.id, p.excerpt]), [[replyId, 'Answer 1.']]);
  assert.deepEqual((await t.api('GET', `/api/chats/${chat.id}`, { token })).body.pins.map((p) => p.id), [replyId]);
  res = await t.api('DELETE', `/api/chats/${chat.id}/pins/${replyId}`, { token });
  assert.deepEqual(res.body.pins, []);

  res = await t.api('POST', `/api/chats/${chat.id}/messages/${replyId}/reactions`, { token, body: { emoji: '❤️' } });
  assert.deepEqual([res.body.reactions, res.body.myReactions, res.body.added], [{ '❤️': 1 }, ['❤️'], true]);
  const other = await signUp('Ravi');
  assert.equal((await t.api('POST', `/api/chats/${chat.id}/messages/${replyId}/reactions`, { token: other.token, body: { emoji: '❤️' } })).status, 404);
  assert.equal((await t.api('POST', `/api/chats/${chat.id}/messages/${replyId}/reactions`, { token, body: { emoji: '💩' } })).status, 400);
  let view = await t.api('GET', `/api/chats/${chat.id}`, { token });
  assert.deepEqual([view.body.messages[1].reactions, view.body.messages[1].myReactions], [{ '❤️': 1 }, ['❤️']]);
  res = await t.api('POST', `/api/chats/${chat.id}/messages/${replyId}/reactions`, { token, body: { emoji: '❤️' } });
  assert.deepEqual([res.body.reactions, res.body.added], [{}, false]);

  res = await t.api('POST', '/api/bookmarks', { token, body: { chatId: chat.id, messageId: replyId, note: 'nice' } });
  assert.equal(res.status, 201);
  view = await t.api('GET', `/api/chats/${chat.id}`, { token });
  assert.equal(view.body.messages[1].bookmarked, true);
  const list = await t.api('GET', '/api/bookmarks', { token });
  assert.deepEqual(list.body.bookmarks.map((b) => [b.message.excerpt, b.chat.id, b.note]), [['Answer 1.', chat.id, 'nice']]);
  assert.equal((await t.api('DELETE', `/api/bookmarks/by-message/${replyId}`, { token })).status, 204);
  assert.equal((await t.api('GET', '/api/bookmarks', { token })).body.bookmarks.length, 0);

  await t.api('POST', `/api/chats/${chat.id}/messages/${replyId}/regenerate`, { token });
  const versions = await t.api('GET', `/api/chats/${chat.id}/messages/${replyId}/versions`, { token });
  assert.deepEqual(versions.body.versions.map((v) => v.content), ['Answer 1.', 'Answer 2.']);
});

test('rewrite chips and the complexity slider make a new labelled version from the previous answer', async () => {
  const { token } = await signUp();
  const fake = useAi();
  const chat = await newChat(token);
  const q = await send(token, chat.id, 'What is a black hole?');
  const res = await t.api('POST', `/api/chats/${chat.id}/messages/${q.body.reply.id}/regenerate`, { token, body: { style: 'shorter' } });
  assert.equal(res.status, 201);
  assert.equal(res.body.reply.variant, 'shorter');
  assert.deepEqual(res.body.reply.branch, { index: 1, count: 2 });
  assert.match(systemOf(fake.chatCalls().at(-1)), /rewrite your previous answer[\s\S]*Answer 1\.[\s\S]*much shorter/);
  const lvl = await t.api('POST', `/api/chats/${chat.id}/messages/${res.body.reply.id}/regenerate`, { token, body: { level: 1 } });
  assert.equal(lvl.body.reply.variant, 'level-1');
  assert.match(systemOf(fake.chatCalls().at(-1)), /10 years old/);
  assert.equal((await t.api('POST', `/api/chats/${chat.id}/messages/${q.body.reply.id}/regenerate`, { token, body: { style: 'shorter', level: 2 } })).status, 400);
  assert.equal((await t.api('POST', `/api/chats/${chat.id}/messages/${q.body.reply.id}/regenerate`, { token, body: { style: 'louder' } })).status, 400);
});

test('pasted attachments are saved apart from the message and sent to the AI with it', async () => {
  const { token } = await signUp();
  const fake = useAi();
  const chat = await newChat(token);
  const long = 'Line of notes. '.repeat(400);
  const res = await send(token, chat.id, 'Summarise the attached notes', { attachments: [{ name: 'notes.txt', text: long }] });
  assert.equal(res.status, 201);
  const q = res.body.messages[0];
  assert.equal(q.content, 'Summarise the attached notes');
  assert.deepEqual([q.attachments[0].name, q.attachments[0].chars], ['notes.txt', long.length]);
  assert.match(JSON.stringify(fake.chatCalls().at(-1).body.input), /attached text: notes\.txt/);
  assert.equal((await send(token, chat.id, 'x', { attachments: [{ name: 'big', text: 'a'.repeat(60_001) }] })).status, 400);
});

test('export as Markdown and text; share a snapshot publicly; rooms cannot be shared', async () => {
  const { token, user } = await signUp();
  useAi();
  const chat = await newChat(token, { title: 'Exam Plan' });
  await send(token, chat.id, 'Plan my week');
  const md = await fetch(`${t.base}/api/chats/${chat.id}/export?format=md`, { headers: { authorization: `Bearer ${token}` } });
  assert.equal(md.status, 200);
  assert.match(md.headers.get('content-disposition'), /filename="exam-plan\.md"/);
  const text = await md.text();
  assert.match(text, /^# Exam Plan/);
  assert.match(text, /### Asha · .*\n\nPlan my week/);
  assert.match(text, /written by AI/);
  const txt = await fetch(`${t.base}/api/chats/${chat.id}/export?format=txt`, { headers: { authorization: `Bearer ${token}` } });
  assert.match(await txt.text(), /Lumen:\nAnswer 1\./);

  const share = await t.api('POST', `/api/chats/${chat.id}/share`, { token });
  assert.equal(share.status, 201);
  assert.match(share.body.share.url, /\/share\/[\w-]{24}$/);
  await send(token, chat.id, 'A private follow-up');
  const pub = await t.api('GET', `/api/shares/${share.body.share.token}`);
  assert.equal(pub.status, 200);
  assert.deepEqual(pub.body.share.messages.map((m) => m.content), ['Plan my week', 'Answer 1.']);
  assert.match(pub.body.share.notice, /AI-generated/);
  assert.equal(JSON.stringify(pub.body).includes(user.email), false);
  assert.equal((await t.api('GET', `/api/chats/${chat.id}/shares`, { token })).body.shares[0].views, 1);
  const other = await signUp('Ravi');
  assert.equal((await t.api('DELETE', `/api/shares/${share.body.share.token}`, { token: other.token })).status, 404);
  assert.equal((await t.api('DELETE', `/api/shares/${share.body.share.token}`, { token })).status, 204);
  assert.equal((await t.api('GET', `/api/shares/${share.body.share.token}`)).status, 404);

  const invite = await t.api('POST', `/api/chats/${chat.id}/room/invite`, { token });
  await t.api('POST', `/api/rooms/join/${invite.body.token}`, { token: other.token });
  assert.equal((await t.api('POST', `/api/chats/${chat.id}/share`, { token })).body.error.code, 'room_share_blocked');
});

test('prompt library: built-ins plus my own slash commands; prompt coach improves a question', async () => {
  const { token } = await signUp();
  let list = await t.api('GET', '/api/prompts', { token });
  assert.ok(list.body.builtIns.some((p) => p.command === 'email'));
  const made = await t.api('POST', '/api/prompts', { token, body: { command: 'Exam-Notes', title: 'Exam notes', text: 'Make exam notes on: ' } });
  assert.equal(made.status, 201);
  assert.equal(made.body.prompt.command, 'exam-notes');
  assert.equal((await t.api('POST', '/api/prompts', { token, body: { command: 'exam-notes', title: 'x', text: 'y' } })).body.error.code, 'command_taken');
  assert.equal((await t.api('POST', '/api/prompts', { token, body: { command: 'email', title: 'x', text: 'y' } })).body.error.code, 'command_taken');
  assert.equal((await t.api('POST', '/api/prompts', { token, body: { command: 'bad command!', title: 'x', text: 'y' } })).status, 400);
  const edited = await t.api('PATCH', `/api/prompts/${made.body.prompt.id}`, { token, body: { title: 'Board exam notes' } });
  assert.equal(edited.body.prompt.title, 'Board exam notes');
  list = await t.api('GET', '/api/prompts', { token });
  assert.deepEqual(list.body.mine.map((p) => p.command), ['exam-notes']);
  assert.equal((await t.api('DELETE', `/api/prompts/${made.body.prompt.id}`, { token })).status, 204);

  const fake = useAi(() => '"Explain how photosynthesis works in plants, step by step, for a class 9 student."');
  const res = await t.api('POST', '/api/ai/improve', { token, body: { text: 'photosynthesis??' } });
  assert.equal(res.body.improved, 'Explain how photosynthesis works in plants, step by step, for a class 9 student.');
  assert.match(promptOf(fake.calls.at(-1)), /do not answer it[\s\S]*photosynthesis\?\?/);
  assert.equal((await t.api('GET', '/api/ai/usage', { token })).body.usage.used, 0);
});

test('stream speed is a saved setting', async () => {
  const { token } = await signUp();
  const res = await t.api('PATCH', '/api/me/settings', { token, body: { streamSpeed: 'instant' } });
  assert.equal(res.body.user.settings.streamSpeed, 'instant');
  assert.equal((await t.api('PATCH', '/api/me/settings', { token, body: { streamSpeed: 'warp' } })).status, 400);
});
