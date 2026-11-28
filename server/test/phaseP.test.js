import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import mongoose from 'mongoose';
import { startTestServer } from './helpers.js';
import { config } from '../src/config.js';
import { errorHandler } from '../src/errors.js';
import { Conversation, ErrorLog, Message, StatusSample, User } from '../src/models/index.js';
import { purgeExpiredTrash } from '../src/services/trash.service.js';
import { __setSentryFetch, parseDsn, reportError, sampleStatus } from '../src/services/monitoring.service.js';
import { scoreAnswer, scriptShare, summarise } from '../eval/score.js';
import { backupTo, restoreFrom } from '../src/backup.js';

let t;
before(async () => { t = await startTestServer(); });
after(() => t.stop());
afterEach(() => { __setSentryFetch(null); config.sentryDsn = ''; });

let seq = 0;
const signUp = async (name = 'Asha') => {
  const r = (await t.api('POST', '/api/auth/register', { body: { name, email: `pp${++seq}@example.com`, password: 'correct horse 1' } })).body;
  return { ...r, id: (await User.findOne({ email: r.user.email }))._id };
};
const chatWith = async (me, title, text = 'hello') => {
  const c = await Conversation.create({ owner: me.id, title, titleSource: 'user', lastMessageAt: new Date() });
  await Message.create({ conversation: c._id, role: 'user', author: me.id, content: text });
  return String(c._id);
};

test('trash: delete hides a chat everywhere, restore brings it back, delete forever removes it', async () => {
  const me = await signUp();
  const id = await chatWith(me, 'Photosynthesis notes', 'photosynthesis needs light');
  const del = (await t.api('DELETE', `/api/chats/${id}`, { token: me.token })).body.deleted;
  assert.equal(del.trashed, true);
  assert.ok(new Date(del.purgeAt) > new Date(Date.now() + 29 * 86_400_000));
  assert.equal((await t.api('GET', `/api/chats/${id}`, { token: me.token })).status, 404);
  assert.equal((await t.api('GET', '/api/chats', { token: me.token })).body.chats.length, 0);
  const found = (await t.api('GET', '/api/chats/search?q=photosynthesis', { token: me.token })).body;
  assert.equal((found.chats?.length ?? 0) + (found.messages?.length ?? 0), 0);
  const trash = (await t.api('GET', '/api/chats/trash', { token: me.token })).body.chats;
  assert.deepEqual(trash.map((c) => [c.id, c.title]), [[id, 'Photosynthesis notes']]);
  // Someone else cannot restore it.
  const other = await signUp('Ravi');
  assert.equal((await t.api('POST', '/api/chats/trash/restore', { token: other.token, body: { ids: [id] } })).status, 404);
  assert.equal((await t.api('POST', '/api/chats/trash/restore', { token: me.token, body: { ids: [id] } })).body.restored, 1);
  assert.equal((await t.api('GET', `/api/chats/${id}`, { token: me.token })).status, 200);
  // Forever.
  await t.api('DELETE', `/api/chats/${id}`, { token: me.token });
  assert.equal((await t.api('POST', '/api/chats/bulk', { token: me.token, body: { ids: [id], action: 'purge' } })).body.deleted, 1);
  assert.equal(await Message.countDocuments({ conversation: id }), 0);
});

test('trash: emptied by hand, or after 30 days by the clean-up; temporary chats skip it; trashed rooms cannot be joined', async () => {
  const me = await signUp();
  const a = await chatWith(me, 'A'); const b = await chatWith(me, 'B');
  await t.api('DELETE', `/api/chats/${a}`, { token: me.token });
  await t.api('DELETE', `/api/chats/${b}`, { token: me.token });
  await Conversation.updateOne({ _id: a }, { $set: { deletedAt: new Date(Date.now() - 31 * 86_400_000) } });
  assert.equal(await purgeExpiredTrash(), 1);
  assert.equal(await Conversation.exists({ _id: a }), null);
  assert.equal((await t.api('DELETE', '/api/chats/trash', { token: me.token })).body.deleted, 1);
  assert.equal(await Conversation.exists({ _id: b }), null);

  const temp = (await t.api('POST', '/api/chats', { token: me.token, body: { temporary: true } })).body.chat;
  assert.equal((await t.api('DELETE', `/api/chats/${temp.id}`, { token: me.token })).body.deleted.trashed, false);

  const room = (await t.api('POST', '/api/chats', { token: me.token, body: {} })).body.chat;
  const invite = (await t.api('POST', `/api/chats/${room.id}/room/invite`, { token: me.token })).body.token;
  await t.api('DELETE', `/api/chats/${room.id}`, { token: me.token });
  const friend = await signUp('Friend');
  assert.equal((await t.api('POST', `/api/rooms/join/${invite}`, { token: friend.token })).status, 404);
});

test('bulk actions: archive, move, tag, export one file, delete and restore — only my own chats', async () => {
  const me = await signUp();
  const ids = [await chatWith(me, 'Algebra', 'x + 1'), await chatWith(me, 'Geometry', 'angles')];
  const other = await signUp('Ravi');
  const theirs = await chatWith(other, 'Theirs');
  const bulk = (body) => t.api('POST', '/api/chats/bulk', { token: me.token, body });
  assert.equal((await bulk({ ids: [...ids, theirs], action: 'archive' })).body.done, 2);
  assert.equal((await Conversation.findById(theirs)).archivedAt, null);
  assert.equal((await t.api('GET', '/api/chats?archived=true', { token: me.token })).body.chats.length, 2);
  await bulk({ ids, action: 'unarchive' });
  await bulk({ ids, action: 'move', category: 'study' });
  await bulk({ ids, action: 'tag', tag: 'Maths' });
  const rows = await Conversation.find({ _id: { $in: ids } }).lean();
  assert.ok(rows.every((c) => c.category === 'study' && c.tags.includes('maths')));
  const exp = await fetch(`${t.base}/api/chats/bulk`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${me.token}` }, body: JSON.stringify({ ids, action: 'export' }) });
  assert.match(exp.headers.get('content-disposition'), /lumen-chats-\d{4}-\d{2}-\d{2}\.md/);
  const text = await exp.text();
  assert.ok(text.includes('# Algebra') && text.includes('# Geometry') && text.includes('x + 1'));
  assert.equal((await bulk({ ids, action: 'delete' })).body.done, 2);
  assert.equal((await t.api('GET', '/api/chats/trash', { token: me.token })).body.chats.length, 2);
  assert.equal((await bulk({ ids, action: 'restore' })).body.restored, 2);
  assert.equal((await bulk({ ids: [theirs], action: 'delete' })).status, 404);
  assert.equal((await bulk({ ids, action: 'explode' })).status, 400);
});

test('errors: server 500s and app errors are logged once per kind per day and sent to Sentry when set', async () => {
  assert.deepEqual(parseDsn('https://abc123@o1.ingest.sentry.io/4507'), { key: 'abc123', host: 'o1.ingest.sentry.io', project: '4507', url: 'https://o1.ingest.sentry.io/api/4507/envelope/' });
  assert.equal(parseDsn('not a dsn'), null);
  const sent = [];
  config.sentryDsn = 'https://abc123@o1.ingest.sentry.io/4507';
  __setSentryFetch(async (url, init) => { sent.push({ url, init }); return new Response('{}', { status: 200 }); });
  // An unexpected error through the real error handler.
  const res = { headersSent: false, statusCode: 0, body: null, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; } };
  const req = { method: 'GET', path: '/api/x', baseUrl: '/api/x', route: { path: '/:id' }, user: null };
  const orig = console.error; console.error = () => {};
  errorHandler(new TypeError('boom: cannot read x'), req, res, () => {});
  console.error = orig;
  assert.equal(res.statusCode, 500);
  let row = null;
  for (let i = 0; i < 40 && !row?.sentToSentry; i++) { await new Promise((r) => setTimeout(r, 50)); row = await ErrorLog.findOne({ message: 'boom: cannot read x' }); }
  assert.deepEqual([row.source, row.path, row.count, row.sentToSentry], ['server', 'GET /api/x/:id', 1, true]);
  assert.equal(sent[0].url, 'https://o1.ingest.sentry.io/api/4507/envelope/');
  assert.match(sent[0].init.headers['X-Sentry-Auth'], /sentry_key=abc123/);
  const [, item, event] = sent[0].init.body.split('\n').map((l) => JSON.parse(l));
  assert.deepEqual([item.type, event.level, event.exception.values[0].value], ['event', 'error', 'boom: cannot read x']);
  // The same error again (same first stack line): counted, not sent again.
  await reportError({ message: 'boom: cannot read x', stack: row.stack });
  assert.equal((await ErrorLog.findById(row._id)).count, 2);
  assert.equal(sent.length, 1);
  // From the app (signed in or not); validated.
  const me = await signUp();
  assert.equal((await t.api('POST', '/api/client-errors', { token: me.token, body: { message: 'ReferenceError: foo is not defined', stack: 'at bar (x.js:1)', path: '/learn?tab=x' } })).status, 204);
  const c = await ErrorLog.findOne({ source: 'client' }).lean();
  assert.deepEqual([c.path, String(c.user)], ['/learn', String(me.id)]);
  assert.equal((await t.api('POST', '/api/client-errors', { body: {} })).status, 400);
  const admin = await signUp('Admin');
  await User.updateOne({ _id: admin.id }, { $set: { role: 'admin' } });
  const list = (await t.api('GET', '/api/admin/errors', { token: admin.token })).body;
  assert.equal(list.sentry, true);
  assert.ok(list.errors.length >= 2);
  assert.equal((await t.api('GET', '/api/admin/errors', { token: me.token })).status, 403);
});

test('status page: public, no user data, built from samples', async () => {
  await StatusSample.deleteMany({});
  await sampleStatus(new Date(Date.now() - 60_000));
  const r = await t.api('GET', '/api/status');
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.components.map((c) => c.id), ['api', 'db', 'ai']);
  assert.equal(r.body.components[1].ok, true);
  assert.ok(['ok', 'degraded'].includes(r.body.overall));
  assert.equal(r.body.uptime24h.samples, 1);
  assert.equal(r.body.uptime24h.database, 100);
  assert.ok(!JSON.stringify(r.body).includes('@example.com'));
});

test('evaluation set: 50 questions, plain rule scoring, drops flagged', () => {
  const items = JSON.parse(readFileSync(new URL('../eval/questions.json', import.meta.url), 'utf8'));
  assert.equal(items.length, 50);
  assert.equal(new Set(items.map((i) => i.id)).size, 50);
  assert.ok(scriptShare('কলকাতা পশ্চিমবঙ্গের রাজধানী', 'bengali') > 0.9);
  const cap = items.find((i) => i.id === 'bn-capital');
  assert.equal(scoreAnswer(cap, 'পশ্চিমবঙ্গের রাজধানী কলকাতা।').pass, true);
  assert.equal(scoreAnswer(cap, 'The capital is Kolkata.').failures.length, 2);
  assert.equal(scoreAnswer(items.find((i) => i.id === 'format-table'), '| Planet | Order |\n|---|---|\n| Mercury | 1 |').pass, true);
  assert.match(scoreAnswer(items.find((i) => i.id === 'brief-one-line'), 'word '.repeat(60)).failures[0], /too long/);
  const prev = { summary: { rate: 1 }, results: [{ id: 'a', pass: true }, { id: 'b', pass: true }] };
  const s = summarise([{ id: 'a', pass: true }, { id: 'b', pass: false }], prev);
  assert.deepEqual([s.rate, s.drop, s.newlyFailing], [0.5, true, ['b']]);
});

test('backup and restore: every document comes back with its types', async () => {
  const me = await signUp('Backup');
  await chatWith(me, 'Keep me', 'important');
  const dir = mkdtempSync(path.join(tmpdir(), 'lumen-backup-'));
  try {
    const manifest = await backupTo(mongoose.connection.db, dir);
    assert.ok(manifest.collections.users >= 1 && manifest.collections.conversations >= 1);
    const target = mongoose.connection.client.db('lumen-restore-test');
    const r = await restoreFrom(target, dir, { drop: true });
    assert.equal(r.ok, true);
    const back = await target.collection('conversations').findOne({ title: 'Keep me' });
    assert.ok(back.createdAt instanceof Date);
    assert.ok(back._id instanceof mongoose.mongo.ObjectId);
    await target.dropDatabase();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
