// Runs against a real, throwaway MongoDB (mongodb-memory-server), never Atlas.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { startTestServer } from './helpers.js';
import {
  User, Persona, Conversation, Message, Feedback, Memory, Document, DocumentChunk, Usage, ResponseCache, RevokedToken,
} from '../src/models/index.js';

let t;
before(async () => { t = await startTestServer(); });
after(() => t.stop());

let seq = 0;
const newUser = (extra = {}) =>
  User.create({ name: 'Asha', email: `asha${++seq}@example.com`, passwordHash: 'not-a-real-hash', ...extra });

const indexNames = async (model) => (await model.collection.indexes()).map((i) => i.name);

test('health reports a connected database', async () => {
  const { status, body } = await t.api('GET', '/api/health');
  assert.equal(status, 200);
  assert.equal(body.ok, true);
  assert.deepEqual(body.database, { configured: true, connected: true });
});

test('user email is unique regardless of case and the hash is hidden by default', async () => {
  await newUser({ email: 'Dup@Example.com' });
  await assert.rejects(newUser({ email: 'dup@example.com' }), /duplicate key/);
  const found = await User.findOne({ email: 'dup@example.com' });
  assert.equal(found.passwordHash, undefined);
  const withHash = await User.findOne({ email: 'dup@example.com' }).select('+passwordHash');
  assert.equal(withHash.passwordHash, 'not-a-real-hash');
});

test('a new user gets the default chatbot settings and JSON never carries secrets', async () => {
  const user = await newUser();
  const json = JSON.parse(JSON.stringify(user));
  assert.equal(json.id, String(user._id));
  assert.equal(json._id, undefined);
  assert.equal(json.passwordHash, undefined);
  assert.equal(json.tokenVersion, undefined);
  assert.equal(json.role, 'user');
  assert.equal(json.settings.botName, 'Lumen');
  assert.equal(json.settings.theme, 'system');
  assert.equal(json.settings.language, 'auto');
  assert.equal(json.settings.memoryEnabled, true);
  assert.equal(json.settings.followUps, true);
  assert.deepEqual(json.settings.voice, { autoRead: false, voiceName: '', rate: 1, voices: { en: '', bn: '', hi: '' }, listenLang: '', inputMode: 'tap', afterSpeech: 'review' });
});

test('settings reject unknown themes and languages', async () => {
  await assert.rejects(newUser({ settings: { theme: 'neon' } }), /theme/);
  await assert.rejects(newUser({ settings: { language: 'klingon' } }), /language/);
});

test('persona names are unique per person, ignoring case, but two people may share one', async () => {
  const a = await newUser();
  const b = await newUser();
  await Persona.create({ owner: a._id, name: 'Study Buddy', tone: 'encouraging', category: 'study' });
  await assert.rejects(Persona.create({ owner: a._id, name: 'study buddy' }), /duplicate key/);
  await Persona.create({ owner: b._id, name: 'Study Buddy' });
  await assert.rejects(Persona.create({ owner: a._id, name: 'X', tone: 'grumpy' }), /tone/);
});

test('a conversation starts with sensible defaults and tags are normalised', async () => {
  const user = await newUser();
  const chat = await Conversation.create({ owner: user._id, tags: [' Exam ', 'DSA'] });
  assert.equal(chat.title, 'New chat');
  assert.equal(chat.titleSource, 'auto');
  assert.equal(chat.category, 'general');
  assert.equal(chat.pinnedAt, null);
  assert.equal(chat.room.enabled, false);
  assert.deepEqual([...chat.tags], ['exam', 'dsa']);
  await assert.rejects(
    Conversation.create({ owner: user._id, tags: Array.from({ length: 11 }, (_, i) => `t${i}`) }),
    /At most 10 tags/,
  );
});

test('messages form a tree: editing an earlier message adds a sibling branch', async () => {
  const user = await newUser();
  const chat = await Conversation.create({ owner: user._id });
  const q1 = await Message.create({ conversation: chat._id, role: 'user', author: user._id, content: 'What is a heap?' });
  const a1 = await Message.create({ conversation: chat._id, parent: q1._id, role: 'assistant', content: 'A tree-based structure...' });
  // The person edits the question: a new user message with the same (null) parent.
  const q1b = await Message.create({ conversation: chat._id, role: 'user', author: user._id, content: 'What is a min-heap?' });
  const roots = await Message.find({ conversation: chat._id, parent: null }).sort({ createdAt: 1 });
  assert.deepEqual(roots.map((m) => String(m._id)), [String(q1._id), String(q1b._id)]);
  const children = await Message.find({ conversation: chat._id, parent: q1._id });
  assert.deepEqual(children.map((m) => String(m._id)), [String(a1._id)]);
  assert.equal(a1.status, 'complete');
  assert.equal(a1.fromCache, false);
  await assert.rejects(Message.create({ conversation: chat._id, role: 'system', content: 'x' }), /role/);
});

test('message text search finds words across chats', async () => {
  const user = await newUser();
  const chat = await Conversation.create({ owner: user._id });
  await Message.create({ conversation: chat._id, role: 'user', content: 'Explain photosynthesis simply' });
  // A detected language on the message must not break the text index.
  await Message.create({ conversation: chat._id, role: 'user', content: 'Recipe for dal makhani', language: 'hinglish' });
  const hits = await Message.find({ $text: { $search: 'photosynthesis' }, conversation: { $in: [chat._id] } });
  assert.equal(hits.length, 1);
  assert.match(hits[0].content, /photosynthesis/);
});

test('one rating per person per reply', async () => {
  const user = await newUser();
  const chat = await Conversation.create({ owner: user._id });
  const reply = await Message.create({ conversation: chat._id, role: 'assistant', content: 'Hi' });
  await Feedback.create({ message: reply._id, conversation: chat._id, user: user._id, rating: 'up' });
  await assert.rejects(
    Feedback.create({ message: reply._id, conversation: chat._id, user: user._id, rating: 'down' }),
    /duplicate key/,
  );
  await assert.rejects(Feedback.create({ message: reply._id, conversation: chat._id, user: (await newUser())._id, rating: 'meh' }), /rating/);
});

test('memories require text and default to manual', async () => {
  const user = await newUser();
  const m = await Memory.create({ user: user._id, text: ' I am vegetarian ' });
  assert.equal(m.text, 'I am vegetarian');
  assert.equal(m.source, 'manual');
  await assert.rejects(Memory.create({ user: user._id, text: '   ' }), /text/);
});

test('document chunks are unique per position within a document', async () => {
  const user = await newUser();
  const doc = await Document.create({ owner: user._id, name: 'notes.pdf', size: 1234 });
  assert.equal(doc.status, 'processing');
  await DocumentChunk.create({ document: doc._id, owner: user._id, index: 0, page: 1, text: 'Intro', embedding: [0.1, 0.2] });
  await assert.rejects(
    DocumentChunk.create({ document: doc._id, owner: user._id, index: 0, page: 2, text: 'Again' }),
    /duplicate key/,
  );
});

test('usage has one row per person per day and checks the day format', async () => {
  const user = await newUser();
  await Usage.create({ user: user._id, day: '2026-11-23', messages: 3 });
  await assert.rejects(Usage.create({ user: user._id, day: '2026-11-23' }), /duplicate key/);
  await assert.rejects(Usage.create({ user: user._id, day: '23/11/2026' }), /day/);
  // Atomic increment used by the usage meter.
  const row = await Usage.findOneAndUpdate(
    { user: user._id, day: '2026-11-24' },
    { $inc: { messages: 1, outputTokens: 40 } },
    { upsert: true, returnDocument: 'after' },
  );
  assert.equal(row.messages, 1);
  assert.equal(row.failures, 0);
});

test('every expected index exists, including the self-expiring ones', async () => {
  const has = async (model, name) => assert.ok((await indexNames(model)).includes(name), `${model.modelName} lacks ${name}`);
  await has(User, 'email_1');
  await has(Persona, 'owner_1_name_1');
  await has(Conversation, 'owner_1_archivedAt_1_pinnedAt_-1_lastMessageAt_-1');
  await has(Conversation, 'room.members.user_1_lastMessageAt_-1');
  await has(Conversation, 'room.inviteTokenHash_1');
  await has(Message, 'conversation_1_parent_1_createdAt_1');
  await has(Message, 'content_text');
  await has(Feedback, 'message_1_user_1');
  await has(DocumentChunk, 'document_1_index_1');
  await has(Usage, 'user_1_day_1');
  const ttl = async (model) => (await model.collection.indexes()).find((i) => i.name === 'expiresAt_1')?.expireAfterSeconds;
  assert.equal(await ttl(ResponseCache), 0);
  assert.equal(await ttl(RevokedToken), 0);
});

test('every registered model is covered by the index export', () => {
  assert.deepEqual(
    Object.keys(mongoose.models).sort(),
    ['AbuseAlert', 'AccountToken', 'AgentRun', 'Announcement', 'ApiKey', 'AuthChallenge', 'AuthFailure', 'Badge', 'Bookmark', 'BridgeCode', 'BridgeLink', 'Budget', 'Canvas', 'ChatVector', 'ClassGroup', 'Conversation', 'CreditEntry', 'DailyAnswer', 'DailyChallenge', 'Deck', 'Digest', 'Document', 'DocumentChunk', 'ErrorLog', 'ExamPlan', 'Expense', 'Experiment', 'FeatureIdea', 'FeatureUsage', 'Feedback', 'FutureMessage', 'GalleryPrompt', 'Game', 'GeneratedImage', 'GuardianInvite', 'Habit', 'HabitCheck', 'IndiaReminder', 'Institution', 'Integration', 'Job', 'JournalEntry', 'JourneySession', 'KidsLock', 'KnowledgeItem', 'Letter', 'LiveSession', 'McpServer', 'Medicine', 'MedicineLog', 'Memory', 'MemoryEvent', 'Message', 'ModelUsage', 'Notification', 'OfficialLetter', 'Passkey', 'Payment', 'Persona', 'PhotoGuide', 'Podcast', 'Poll',
      'PushSubscription', 'QuestionVector', 'QueuedQuestion', 'Quiz', 'Recording', 'Report', 'ResponseCache', 'RevokedToken', 'RoomTodo', 'SavedPrompt', 'ScheduledPrompt', 'SchemeLink', 'Session', 'Share', 'SiteSettings', 'SmartFolder', 'SolutionCheck', 'StatusSample', 'Story', 'StudyNote', 'StudySession', 'Trip', 'Upload', 'Usage', 'User', 'VideoSummary', 'VocabWord', 'Webhook', 'WhatsNew', 'Widget', 'WidgetDay', 'Workflow', 'WorkflowRun'],
  );
});
