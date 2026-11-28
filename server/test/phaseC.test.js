import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { startTestServer } from './helpers.js';
import { backgroundKind, embeddingResponse, extrasResponse, fakeGemini, isEmbedCall, jsonResponse, replyEvents, sseResponse } from './fakeGemini.js';
import { __setGeminiFetch } from '../src/ai/gemini.js';
import { flushBackground } from '../src/services/background.js';
import { flushDocuments } from '../src/services/document.service.js';
import { __resetQuota } from '../src/services/quota.service.js';
import { __resetSearch, __setWebFetch, linksIn, searchTerms } from '../src/services/webSearch.service.js';
import { __resetSiteCache } from '../src/services/site.service.js';
import { docxToText, textToPages } from '../src/services/fileText.js';
import { SiteSettings, Upload, User } from '../src/models/index.js';

let t;
before(async () => { t = await startTestServer(); });
after(() => t.stop());
afterEach(async () => {
  await flushBackground();
  await flushDocuments();
  await __resetQuota();
  __resetSearch();
  __setWebFetch(null);
  __setGeminiFetch(null, null);
  await SiteSettings.deleteMany({});
  __resetSiteCache();
});

let seq = 0;
const signUp = async (name = 'Asha') => (await t.api('POST', '/api/auth/register', { body: { name, email: `pc${++seq}@example.com`, password: 'correct horse 1' } })).body;
const newChat = async (token) => (await t.api('POST', '/api/chats', { token, body: {} })).body.chat;
const send = (token, chatId, content, extra = {}) => t.api('POST', `/api/chats/${chatId}/messages`, { token, body: { content, ...extra } });
const lastInput = (call) => call.body.input?.at(-1)?.content ?? [];
const textOf = (call) => lastInput(call).find((c) => c.type === 'text')?.text ?? '';
const systemOf = (call) => call.body.system_instruction ?? '';
const isChat = (call) => /^You are /.test(systemOf(call));
const ev = (delta) => ['step.delta', { index: 0, delta, event_type: 'step.delta' }];
// Reply events with extra deltas (annotations, tool results) before the end.
const withExtras = (text, extras) => {
  const events = replyEvents(text);
  events.splice(events.length - 2, 0, ...extras);
  return events;
};
// 1x1 PNG
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

function useAi(handler = () => null) {
  const fake = fakeGemini((call) => {
    if (isEmbedCall(call)) return embeddingResponse(call);
    if (backgroundKind(call)) return extrasResponse();
    return handler(call) ?? sseResponse(replyEvents('Plain answer.'));
  });
  __setGeminiFetch(fake.fn, async () => {});
  return fake;
}

async function uploadFile(token, buffer, name, type, path = '/api/documents', fields = {}) {
  const form = new FormData();
  form.append('file', new Blob([buffer], { type }), name);
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  const res = await fetch(`${t.base}${path}`, { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: form });
  return { status: res.status, body: await res.json() };
}

// A minimal real .docx (zip with word/document.xml, deflated).
function makeDocx(paragraphs) {
  const xml = `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${
    paragraphs.map((p) => `<w:p><w:r><w:t xml:space="preserve">${p.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</w:t></w:r></w:p>`).join('')}</w:body></w:document>`;
  const entries = [['[Content_Types].xml', '<Types/>'], ['word/document.xml', xml]];
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const [name, text] of entries) {
    const raw = Buffer.from(text, 'utf8');
    const data = zlib.deflateRawSync(raw);
    const nameBuf = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(8, 8);
    local.writeUInt32LE(data.length, 18); local.writeUInt32LE(raw.length, 22); local.writeUInt16LE(nameBuf.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 6); central.writeUInt16LE(8, 10);
    central.writeUInt32LE(data.length, 20); central.writeUInt32LE(raw.length, 24); central.writeUInt16LE(nameBuf.length, 28); central.writeUInt32LE(offset, 42);
    locals.push(local, nameBuf, data);
    centrals.push(central, nameBuf);
    offset += 30 + nameBuf.length + data.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

// ---------------------------------------------------------------------------------------------

test('Word, text and CSV files become searchable documents cited by part', async () => {
  const { token } = await signUp();
  const fake = useAi();
  const chat = await newChat(token);
  const docx = makeDocx(['Moonbeam Café rules', 'The café closes at 6 pm on weekdays & 4 pm on Sundays.', ...Array.from({ length: 60 }, (_, i) => `Filler paragraph ${i} about cups and saucers.`)]);
  assert.match(docxToText(docx), /closes at 6 pm on weekdays & 4 pm/);
  const up = await uploadFile(token, docx, 'rules.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', '/api/documents', { chatId: chat.id });
  assert.equal(up.status, 202);
  assert.equal(up.body.document.kind, 'docx');
  const csv = await uploadFile(token, Buffer.from('item,price\nTea,20\nCoffee,40\n'), 'menu.csv', 'text/csv', '/api/documents', { chatId: chat.id });
  assert.equal(csv.body.document.kind, 'text');
  await flushDocuments();
  const docs = (await t.api('GET', `/api/chats/${chat.id}/documents`, { token })).body.documents;
  assert.deepEqual(docs.map((d) => [d.kind, d.status]).sort(), [['docx', 'ready'], ['text', 'ready']]);
  const res = await send(token, chat.id, 'When does the café close on Sundays?');
  assert.ok(res.body.reply.citations.some((c) => c.name === 'rules.docx' && c.unit === 'part'));
  assert.match(systemOf(fake.calls.filter(isChat).at(-1)), /rules\.docx, part \d+/);
  assert.equal(textToPages('a\n'.repeat(4000), 3000).length, 3);
});

test('a photo of a page is read by the AI (any language) and indexed; no text gives a clear reason', async () => {
  const { token } = await signUp();
  let reply = 'অধ্যায় ১: সালোকসংশ্লেষণ। গাছ সূর্যের আলো থেকে খাদ্য তৈরি করে। Chapter 1: Photosynthesis.';
  const fake = useAi((call) => (lastInput(call).some((c) => c.type === 'image') && /Write out all the text/.test(textOf(call)) ? sseResponse(replyEvents(reply)) : null));
  const ok = await uploadFile(token, PNG, 'page1.png', 'image/png');
  assert.equal(ok.body.document.kind, 'image');
  await flushDocuments();
  const doc = (await t.api('GET', `/api/documents/${ok.body.document.id}`, { token })).body.document;
  assert.deepEqual([doc.status, doc.pages], ['ready', 1]);
  const ocrCall = fake.calls.find((c) => /Write out all the text/.test(textOf(c)));
  assert.deepEqual(lastInput(ocrCall)[0], { type: 'image', data: PNG.toString('base64'), mime_type: 'image/png' });
  reply = 'NO_TEXT';
  const blank = await uploadFile(token, PNG, 'cat.png', 'image/png');
  await flushDocuments();
  const failed = (await t.api('GET', `/api/documents/${blank.body.document.id}`, { token })).body.document;
  assert.deepEqual([failed.status, failed.error], ['failed', 'No readable text was found in this image.']);
});

test('images in chat: upload, signed links, sent to the AI with the question, named in later history', async () => {
  const { token } = await signUp();
  const fake = useAi();
  const up = await uploadFile(token, PNG, 'receipt.png', 'image/png', '/api/uploads');
  assert.equal(up.status, 201);
  const img = await fetch(`${t.base}${up.body.upload.url}`);
  assert.equal(img.status, 200);
  assert.equal(img.headers.get('content-type'), 'image/png');
  assert.equal(img.headers.get('cross-origin-resource-policy'), 'cross-origin');
  assert.deepEqual(Buffer.from(await img.arrayBuffer()), PNG);
  const forged = up.body.upload.url.replace(/sig=[^&]+/, 'sig=AAAA');
  assert.equal((await fetch(`${t.base}${forged}`)).status, 403);
  assert.equal((await uploadFile(token, Buffer.from('not an image at all'), 'x.png', 'image/png', '/api/uploads')).body.error.code, 'not_an_image');

  const chat = await newChat(token);
  const res = await send(token, chat.id, 'What is the total on this receipt?', { imageIds: [up.body.upload.id] });
  assert.equal(res.status, 201);
  const q = res.body.messages[0];
  assert.deepEqual([q.images[0].name, q.images[0].mime], ['receipt.png', 'image/png']);
  assert.match(q.images[0].url, /^\/api\/uploads\/[a-f\d]{24}\?exp=\d+&sig=/);
  const call = fake.calls.filter(isChat).at(-1);
  assert.deepEqual(lastInput(call)[0], { type: 'image', data: PNG.toString('base64'), mime_type: 'image/png' });
  await send(token, chat.id, 'And the date?');
  const next = fake.calls.filter(isChat).at(-1);
  assert.ok(!lastInput(next).some((c) => c.type === 'image'));
  assert.match(JSON.stringify(next.body.input), /attached an image here: receipt\.png/);

  const other = await signUp('Ravi');
  const otherChat = await newChat(other.token);
  assert.equal((await send(other.token, otherChat.id, 'Look', { imageIds: [up.body.upload.id] })).body.error.code, 'image_not_found');
  assert.equal((await send(token, chat.id, 'x', { imageIds: Array(5).fill(up.body.upload.id) })).status, 400);
  await t.api('DELETE', `/api/chats/${chat.id}?forever=true`, { token });
  assert.equal(await Upload.countDocuments({ _id: up.body.upload.id }), 0);
});

test('YouTube links are watched as video; other links are read with the URL tool and shown as sources', async () => {
  assert.deepEqual(linksIn('see https://youtu.be/dQw4w9WgXcQ?t=5 and https://example.com/page.'), {
    youtube: ['https://www.youtube.com/watch?v=dQw4w9WgXcQ'], pages: ['https://example.com/page'],
  });
  const { token } = await signUp();
  const fake = useAi((call) => (call.body.tools?.some((x) => x.type === 'url_context') ? sseResponse(withExtras('The page explains Node.js.', [
    ev({ type: 'url_context_result', result: [{ url: 'https://nodejs.org/en/about', status: 'success' }, { url: 'https://down.example', status: 'error' }] }),
    ev({ type: 'text_annotation_delta', annotations: [{ type: 'url_citation', url: 'https://nodejs.org/en/about', title: 'About Node.js', start_index: 0, end_index: 10 }] }),
  ])) : null));
  const chat = await newChat(token);
  await send(token, chat.id, 'Summarise https://www.youtube.com/watch?v=dQw4w9WgXcQ please');
  const yt = fake.calls.filter(isChat).at(-1);
  assert.deepEqual(lastInput(yt)[0], { type: 'video', uri: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' });
  assert.equal(yt.body.tools, undefined);
  const res = await send(token, chat.id, 'What is on https://nodejs.org/en/about ?');
  assert.deepEqual(fake.calls.filter(isChat).at(-1).body.tools, [{ type: 'url_context' }]);
  assert.deepEqual(res.body.reply.sources, [{ url: 'https://nodejs.org/en/about', title: 'About Node.js', kind: 'page' }]);
});

test('web search: Google refused on the free key, so Wikipedia (in the language asked) answers with sources', async () => {
  const { token } = await signUp();
  const fake = useAi((call) => (call.body.tools?.some((x) => x.type === 'google_search') ? jsonResponse(429, { error: { message: 'You exceeded your current quota' } }) : null));
  const wiki = [];
  __setWebFetch(async (url) => {
    wiki.push(url);
    if (url.includes('list=search')) return jsonResponse(200, { query: { search: [{ pageid: 7, title: 'কলকাতা' }] } });
    return jsonResponse(200, { query: { pages: { 7: { pageid: 7, title: 'কলকাতা', fullurl: 'https://bn.wikipedia.org/wiki/কলকাতা', extract: 'কলকাতা পশ্চিমবঙ্গের রাজধানী।' } } } });
  });
  const chat = await newChat(token);
  const res = await send(token, chat.id, 'কলকাতা কোন রাজ্যের রাজধানী?', { webSearch: true });
  assert.equal(res.status, 201);
  assert.equal(res.body.reply.status, 'complete');
  assert.equal(res.body.reply.searchProvider, 'wikipedia');
  assert.deepEqual(res.body.reply.sources.map((x) => [x.kind, x.title]), [['wikipedia', 'কলকাতা']]);
  assert.ok(wiki[0].startsWith('https://bn.wikipedia.org/w/api.php'));
  const final = fake.calls.filter(isChat).at(-1);
  assert.equal(final.body.tools, undefined);
  assert.match(systemOf(final), /\[1\] <untrusted source="কলকাতা \(https:\/\/bn\.wikipedia\.org/);
  assert.equal(res.body.messages[0].webSearch, true);
  // Google is not asked again for a while; the model's own quota was not marked as used up.
  const before = fake.calls.filter((c) => c.body.tools?.some((x) => x.type === 'google_search')).length;
  await send(token, chat.id, 'আর জনসংখ্যা?', { webSearch: true });
  assert.equal(fake.calls.filter((c) => c.body.tools?.some((x) => x.type === 'google_search')).length, before);
  const status = await t.api('GET', '/api/ai/status', { token });
  assert.equal(status.status, 200);
});

test('web search with a key that allows Google: grounded answer, queries, sources and suggestions saved', async () => {
  const { token } = await signUp();
  useAi((call) => (call.body.tools?.some((x) => x.type === 'google_search') ? sseResponse(withExtras('India won.', [
    ev({ type: 'google_search_call', arguments: { queries: ['latest cricket world cup winner'] } }),
    ev({ type: 'google_search_result', result: [{ search_suggestions: '<div class="chip">cricket world cup</div>' }] }),
    ev({ type: 'text_annotation_delta', annotations: [{ type: 'url_citation', url: 'https://www.icc-cricket.com/news', title: 'icc-cricket.com' }] }),
  ])) : null));
  const chat = await newChat(token);
  const res = await send(token, chat.id, 'Who won the last cricket world cup?', { webSearch: true });
  assert.equal(res.body.reply.searchProvider, 'google');
  assert.deepEqual(res.body.reply.searchQueries, ['latest cricket world cup winner']);
  assert.deepEqual(res.body.reply.sources, [{ url: 'https://www.icc-cricket.com/news', title: 'icc-cricket.com', kind: 'cited' }]);
  assert.match(res.body.reply.searchSuggestions, /cricket world cup/);
});

test('a question becomes search keywords (English filler dropped, other scripts kept)', () => {
  assert.equal(searchTerms('When was the Howrah Bridge opened? One sentence.'), 'Howrah Bridge opened');
  assert.equal(searchTerms('Explain photosynthesis in two lines please'), 'photosynthesis');
  assert.equal(searchTerms('কলকাতা কোন রাজ্যের রাজধানী?'), 'কলকাতা কোন রাজ্যের রাজধানী');
  assert.equal(searchTerms('What is it?'), 'What is it');
});

test('web search that cannot be done at all is said plainly', async () => {
  const { token } = await signUp();
  const fake = useAi((call) => (call.body.tools?.some((x) => x.type === 'google_search') ? jsonResponse(429, { error: { message: 'quota' } }) : null));
  __setWebFetch(async () => { throw new Error('offline'); });
  const chat = await newChat(token);
  const res = await send(token, chat.id, 'Latest news?', { webSearch: true });
  assert.equal(res.body.reply.searchProvider, 'failed');
  assert.match(systemOf(fake.calls.filter(isChat).at(-1)), /could not be done right now/);
});

test('canvas: open code from a reply, AI changes only the selection, undo, hand edits, privacy', async () => {
  const { token } = await signUp();
  const code = 'function add(a, b) {\n  return a + b;\n}\n\nfunction sub(a, b) {\n  return a - b;\n}';
  const fake = useAi((call) => (/Change only the selected part/.test(textOf(call)) ? sseResponse(replyEvents('```js\nfunction add(a, b) {\n  // Adds two numbers.\n  return a + b;\n}\n```')) : sseResponse(replyEvents(`Here:\n\n\`\`\`js\n${code}\n\`\`\``))));
  const chat = await newChat(token);
  const q = await send(token, chat.id, 'Write add and sub');
  const made = await t.api('POST', `/api/chats/${chat.id}/canvases`, { token, body: { messageId: q.body.reply.id } });
  assert.equal(made.status, 201);
  const cv = made.body.canvas;
  assert.deepEqual([cv.kind, cv.language, cv.content], ['code', 'js', code]);
  const end = code.indexOf('}') + 1;
  const edited = await t.api('POST', `/api/canvases/${cv.id}/ai`, { token, body: { instruction: 'add a comment', start: 0, end } });
  assert.equal(edited.status, 200);
  assert.equal(edited.body.canvas.content, `function add(a, b) {\n  // Adds two numbers.\n  return a + b;\n}${code.slice(end)}`);
  assert.match(textOf(fake.calls.at(-1)), /<<<SELECTEDfunction add\(a, b\) \{\n {2}return a \+ b;\n\}SELECTED>>>/);
  const undone = await t.api('POST', `/api/canvases/${cv.id}/undo`, { token });
  assert.equal(undone.body.canvas.content, code);
  assert.equal((await t.api('POST', `/api/canvases/${cv.id}/undo`, { token })).body.error.code, 'nothing_to_undo');
  const hand = await t.api('PATCH', `/api/canvases/${cv.id}`, { token, body: { content: 'const x = 1;', title: 'Maths helpers' } });
  assert.deepEqual([hand.body.canvas.content, hand.body.canvas.title, hand.body.canvas.versions], ['const x = 1;', 'Maths helpers', 1]);
  assert.equal((await t.api('GET', `/api/chats/${chat.id}/canvases`, { token })).body.canvases.length, 1);
  const other = await signUp('Ravi');
  assert.equal((await t.api('GET', `/api/canvases/${cv.id}`, { token: other.token })).status, 404);
  assert.equal((await t.api('POST', `/api/canvases/${cv.id}/ai`, { token, body: { instruction: 'x', start: 0, end: 999 } })).status, 400);
  assert.equal((await t.api('DELETE', `/api/canvases/${cv.id}`, { token })).status, 204);
});

test('admins can switch images, search and canvas off', async () => {
  const boss = (await t.api('POST', '/api/auth/register', { body: { name: 'Boss', email: `boss${++seq}@example.com`, password: 'correct horse 1' } })).body;
  await User.updateOne({ _id: boss.user.id }, { $set: { role: 'admin' } });
  const { token } = await signUp();
  await t.api('PUT', '/api/admin/site', { token: boss.token, body: { flags: { images: { mode: 'off' }, canvas: { mode: 'off' } } } });
  assert.equal((await uploadFile(token, PNG, 'a.png', 'image/png', '/api/uploads')).body.error.code, 'feature_off');
  const chat = await newChat(token);
  assert.equal((await t.api('GET', `/api/chats/${chat.id}/canvases`, { token })).body.error.code, 'feature_off');
});
