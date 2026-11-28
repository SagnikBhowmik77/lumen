import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer } from './helpers.js';
import { backgroundKind, embeddingResponse, fakeGemini, isEmbedCall, jsonResponse, replyEvents, sseResponse } from './fakeGemini.js';
import { makePdf } from './makePdf.js';
import { __setGeminiFetch } from '../src/ai/gemini.js';
import { config } from '../src/config.js';
import { flushTitles } from '../src/services/title.service.js';
import { flushSuggestions } from '../src/services/suggestions.service.js';
import { flushMemories } from '../src/services/memory.service.js';
import { chunkPages, citationsFrom, flushDocuments } from '../src/services/document.service.js';
import { Conversation, Document, DocumentChunk } from '../src/models/index.js';

let t;
before(async () => { t = await startTestServer(); });
after(() => t.stop());
afterEach(async () => {
  await Promise.all([flushDocuments(), flushTitles(), flushSuggestions(), flushMemories()]);
  __setGeminiFetch(null, null);
});

let fake;
// embed: 'ok' (fake embeddings), or a Response-making function for embedding requests.
const use = ({ answer = 'From your notes: plants use sunlight (biology.pdf, p. 1).', embed = 'ok' } = {}) => {
  fake = fakeGemini((call) => {
    if (isEmbedCall(call)) return embed === 'ok' ? embeddingResponse(call) : embed(call);
    if (backgroundKind(call)) return sseResponse(replyEvents('[]'));
    return sseResponse(replyEvents(answer));
  });
  __setGeminiFetch(fake.fn, async () => {});
};
const embedCalls = () => fake.calls.filter(isEmbedCall);
const chatCalls = () => fake.calls.filter((c) => !isEmbedCall(c) && !backgroundKind(c));

let seq = 0;
const signUp = async (name = 'Asha') => (await t.api('POST', '/api/auth/register', { body: { name, email: `doc${++seq}@example.com`, password: 'correct horse 1' } })).body;
const newChat = async (token) => (await t.api('POST', '/api/chats', { token, body: {} })).body.chat;
async function upload(token, bytes, { name = 'biology.pdf', chatId, type = 'application/pdf' } = {}) {
  const form = new FormData();
  form.append('file', new Blob([bytes], { type }), name);
  if (chatId) form.append('chatId', chatId);
  const res = await fetch(`${t.base}/api/documents`, { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: form });
  return { status: res.status, body: await res.json() };
}

const BIOLOGY = makePdf([
  'Photosynthesis is how plants make food. Plants use sunlight, water and carbon dioxide to make glucose and oxygen in the chloroplast.',
  'The mitochondria is the powerhouse of the cell. It turns glucose into energy through cellular respiration.',
  'The water cycle moves water through evaporation, condensation and precipitation.',
]);

test('a PDF is read page by page, indexed, and attached to the chat', async () => {
  const { token, user } = await signUp();
  const chat = await newChat(token);
  use();
  const res = await upload(token, BIOLOGY, { chatId: chat.id });
  assert.equal(res.status, 202, JSON.stringify(res.body));
  assert.equal(res.body.document.status, 'processing');
  await flushDocuments();

  const doc = (await t.api('GET', `/api/documents/${res.body.document.id}`, { token })).body.document;
  assert.equal(doc.status, 'ready');
  assert.equal(doc.pages, 3);
  assert.equal(doc.chunkCount, 3);
  const chunks = await DocumentChunk.find({ document: doc.id }).sort({ index: 1 });
  assert.deepEqual(chunks.map((c) => c.page), [1, 2, 3]);
  assert.match(chunks[1].text, /powerhouse of the cell/);
  assert.equal(chunks[0].embedding.length, 64);
  assert.ok(chunks.every((c) => String(c.owner) === user.id));
  // Embedded with the configured model and dimensions, the file name as the title.
  const request = embedCalls()[0].body.requests[0];
  assert.equal(request.model, `models/${config.ai.gemini.embedModel}`);
  assert.equal(request.output_dimensionality, config.ai.gemini.embedDimensions);
  assert.match(request.content.parts[0].text, /^title: biology\.pdf \| text: Photosynthesis/);

  const attached = await t.api('GET', `/api/chats/${chat.id}/documents`, { token });
  assert.deepEqual(attached.body.documents.map((d) => d.name), ['biology.pdf']);
  assert.deepEqual((await t.api('GET', `/api/chats/${chat.id}`, { token })).body.chat.documents, [doc.id]);
  assert.equal((await t.api('GET', '/api/documents', { token })).body.documents.length, 1);
});

test('questions are answered from the closest pages, with page citations', async () => {
  const { token } = await signUp();
  const chat = await newChat(token);
  use();
  await upload(token, BIOLOGY, { chatId: chat.id });
  await flushDocuments();

  use();
  const res = await t.api('POST', `/api/chats/${chat.id}/messages`, { token, body: { content: 'How do plants make food from sunlight? Explain photosynthesis.' } });
  assert.equal(res.status, 201);
  // The question was embedded as a search query...
  assert.match(embedCalls()[0].body.requests[0].content.parts[0].text, /^task: search result \| query: How do plants/);
  // ...and the best page went into the prompt, numbered, with its page.
  const system = chatCalls()[0].body.system_instruction;
  assert.match(system, /\[1\] <untrusted source="biology\.pdf, page 1">\nPhotosynthesis is how plants make food/);
  assert.match(system, /cite the source like \(notes\.pdf, p\. 3\)/);
  assert.doesNotMatch(system, /water cycle/);
  // The reply keeps where its answer came from.
  const reply = res.body.reply;
  assert.equal(reply.citations[0].name, 'biology.pdf');
  assert.equal(reply.citations[0].page, 1);
  assert.match(reply.citations[0].snippet, /^Photosynthesis/);
  assert.deepEqual((await t.api('GET', `/api/chats/${chat.id}`, { token })).body.messages[1].citations, reply.citations);
});

test('chats without documents never call the embedding API', async () => {
  const { token } = await signUp();
  const chat = await newChat(token);
  use({ answer: 'Hello!' });
  await t.api('POST', `/api/chats/${chat.id}/messages`, { token, body: { content: 'Hi there' } });
  assert.equal(embedCalls().length, 0);
});

test('only files Lumen can read are accepted, judged by their bytes', async () => {
  const { token } = await signUp();
  use();
  const binary = await upload(token, Buffer.from([0x00, 0x01, 0x02, 0x03, 0x7f, 0x45, 0x4c, 0x46]), { name: 'program.exe', type: 'application/octet-stream' });
  assert.equal(binary.status, 415);
  assert.equal(binary.body.error.code, 'unsupported_file');
  // A binary renamed to .txt is still not text.
  const renamed = await upload(token, Buffer.from([0x00, 0x00, 0xff, 0x10, 0x20]), { name: 'notes.txt', type: 'text/plain' });
  assert.equal(renamed.body.error.code, 'unsupported_file');
  const res = await fetch(`${t.base}/api/documents`, { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: new FormData() });
  assert.equal(res.status, 400);
  const huge = await upload(token, Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(config.documents.maxUploadBytes + 1)]));
  assert.equal(huge.status, 413);
  assert.equal((await Document.countDocuments({})) >= 0, true);
});

test('unreadable, image-only and un-indexable PDFs fail with a clear reason', async () => {
  const { token } = await signUp();
  use();
  const broken = await upload(token, Buffer.from('%PDF-1.4\nthis is not really a pdf'), { name: 'broken.pdf' });
  const blank = await upload(token, makePdf(['', '']), { name: 'scan.pdf' });
  await flushDocuments();
  const get = async (id) => (await t.api('GET', `/api/documents/${id}`, { token })).body.document;
  const b = await get(broken.body.document.id);
  assert.equal(b.status, 'failed');
  assert.match(b.error, /could not be read/);
  const s = await get(blank.body.document.id);
  assert.equal(s.status, 'failed');
  assert.match(s.error, /no selectable text/);

  use({ embed: () => jsonResponse(403, { error: { message: 'API key not valid' } }) });
  const unindexed = await upload(token, BIOLOGY, { name: 'later.pdf' });
  await flushDocuments();
  const u = await get(unindexed.body.document.id);
  assert.equal(u.status, 'failed');
  assert.match(u.error, /could not index/);
  assert.equal(await DocumentChunk.countDocuments({ document: u.id }), 0);
});

test('if document search fails while answering, the reply still comes, without citations', async () => {
  const { token } = await signUp();
  const chat = await newChat(token);
  use();
  await upload(token, BIOLOGY, { chatId: chat.id });
  await flushDocuments();
  use({ answer: 'General answer.', embed: () => jsonResponse(400, { error: { message: 'bad request' } }) });
  const res = await t.api('POST', `/api/chats/${chat.id}/messages`, { token, body: { content: 'What is photosynthesis?' } });
  assert.equal(res.body.reply.status, 'complete');
  assert.deepEqual(res.body.reply.citations, []);
  assert.doesNotMatch(chatCalls()[0].body.system_instruction, /biology\.pdf/);
});

test('attaching and detaching: the chat owner\'s own documents only, a few per chat', async () => {
  const owner = await signUp('Owner');
  const member = await signUp('Member');
  const chat = await newChat(owner.token);
  await Conversation.updateOne({ _id: chat.id }, { $set: { 'room.enabled': true, 'room.members': [{ user: member.user.id }] } });
  use();
  const doc = (await upload(owner.token, BIOLOGY)).body.document;
  const theirs = (await upload(member.token, BIOLOGY, { name: 'member.pdf' })).body.document;
  await flushDocuments();

  const attach = (token, documentId) => t.api('POST', `/api/chats/${chat.id}/documents`, { token, body: { documentId } });
  assert.deepEqual((await attach(owner.token, doc.id)).body.documents.map((d) => d.id), [doc.id]);
  // Attaching twice is harmless.
  assert.equal((await attach(owner.token, doc.id)).body.documents.length, 1);
  assert.equal((await attach(owner.token, theirs.id)).status, 404);
  assert.equal((await attach(member.token, theirs.id)).status, 403);
  // Members can see what the room answers from.
  assert.deepEqual((await t.api('GET', `/api/chats/${chat.id}/documents`, { token: member.token })).body.documents.map((d) => d.name), ['biology.pdf']);

  const saved = config.documents.maxPerChat;
  config.documents.maxPerChat = 1;
  try {
    const second = (await upload(owner.token, BIOLOGY, { name: 'second.pdf' })).body.document;
    await flushDocuments();
    const full = await attach(owner.token, second.id);
    assert.equal(full.status, 409);
    assert.equal(full.body.error.code, 'chat_documents_full');
  } finally {
    config.documents.maxPerChat = saved;
  }
  const detached = await t.api('DELETE', `/api/chats/${chat.id}/documents/${doc.id}`, { token: owner.token });
  assert.deepEqual(detached.body.documents, []);
});

test('deleting a document removes its text and takes it off every chat', async () => {
  const { token } = await signUp();
  const chat = await newChat(token);
  use();
  const doc = (await upload(token, BIOLOGY, { chatId: chat.id })).body.document;
  await flushDocuments();
  assert.equal((await t.api('DELETE', `/api/documents/${doc.id}`, { token })).status, 204);
  assert.equal(await DocumentChunk.countDocuments({ document: doc.id }), 0);
  assert.deepEqual((await Conversation.findById(chat.id)).documents, []);
  assert.equal((await t.api('GET', `/api/documents/${doc.id}`, { token })).status, 404);
  const other = await signUp('Ravi');
  assert.equal((await t.api('DELETE', `/api/documents/${doc.id}`, { token: other.token })).status, 404);
});

test('each person can keep a limited number of documents', async () => {
  const { token } = await signUp();
  use();
  const saved = config.documents.maxPerUser;
  config.documents.maxPerUser = 1;
  try {
    assert.equal((await upload(token, BIOLOGY)).status, 202);
    const second = await upload(token, BIOLOGY, { name: 'two.pdf' });
    assert.equal(second.status, 409);
    assert.equal(second.body.error.code, 'documents_full');
  } finally {
    config.documents.maxPerUser = saved;
  }
});

test('long pages are split into overlapping chunks that keep their page number', () => {
  const sentence = 'This is a sentence about graphs and trees. ';
  const chunks = chunkPages([sentence.repeat(80), 'Short page two.']);
  const pageOne = chunks.filter((c) => c.page === 1);
  assert.ok(pageOne.length >= 3, `expected several chunks, got ${pageOne.length}`);
  assert.ok(pageOne.every((c) => c.text.length <= 1200));
  // Neighbouring chunks overlap: the end of one chunk reappears at the start of the next.
  assert.ok(pageOne[0].text.includes(pageOne[1].text.slice(0, 40)));
  assert.deepEqual(chunks.at(-1), { page: 2, text: 'Short page two.', index: chunks.length - 1 });
  assert.deepEqual(citationsFrom([
    { document: 'd1', name: 'a.pdf', page: 1, text: 'x' }, { document: 'd1', name: 'a.pdf', page: 1, text: 'y' }, { document: 'd1', name: 'a.pdf', page: 2, text: 'z' },
  ]).map((c) => c.page), [1, 2]);
});
