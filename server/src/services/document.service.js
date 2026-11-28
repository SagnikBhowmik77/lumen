// Chat with your PDF: upload -> text per page (unpdf, pure JS) -> overlapping chunks -> Gemini
// embeddings -> stored with their page numbers. When a chat has documents attached, each question
// is embedded and the closest chunks go into the prompt, so answers can cite pages.
// Only the extracted text is stored, never the file itself.
import { extractText, getDocumentProxy } from 'unpdf';
import { detectKind, docxToText, imageType, textToPages } from './fileText.js';
import { getProvider } from '../ai/provider.js';
import { config } from '../config.js';
import { HttpError } from '../errors.js';
import { embedTexts } from '../ai/gemini.js';
import { Conversation, Document, DocumentChunk } from '../models/index.js';
import { loadChat } from './chat.service.js';

const CHUNK_SIZE = 1200;
const CHUNK_OVERLAP = 200;
const EXCERPT_BUDGET = 9000; // characters of document text per answer

const pending = new Set();
const listeners = new Set();

export function onDocument(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const flushDocuments = () => Promise.allSettled([...pending]);

export function serializeDocument(d) {
  return {
    id: String(d._id), name: d.name, kind: d.kind ?? 'pdf', size: d.size, pages: d.pages, status: d.status, error: d.error ?? null,
    chunkCount: d.chunkCount, createdAt: d.createdAt, updatedAt: d.updatedAt,
  };
}

// ---------------------------------------------------------------------------------------------
// Text

export async function extractPages(buffer) {
  const pdf = await getDocumentProxy(new Uint8Array(buffer));
  const { text } = await extractText(pdf, { mergePages: false });
  return text.map((t) => String(t ?? '').replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim());
}

// Splits each page into ~1200-character chunks that overlap by ~200, cutting at a paragraph or
// sentence end where possible. Chunks never span pages, so each has one page number.
export function chunkPages(pages, size = CHUNK_SIZE, overlap = CHUNK_OVERLAP) {
  const chunks = [];
  pages.forEach((pageText, i) => {
    const text = pageText.trim();
    let start = 0;
    while (start < text.length) {
      let end = Math.min(text.length, start + size);
      if (end < text.length) {
        const window = text.slice(start + Math.floor(size / 2), end);
        const cut = Math.max(window.lastIndexOf('\n'), window.lastIndexOf('. '), window.lastIndexOf('। '));
        if (cut > 0) end = start + Math.floor(size / 2) + cut + 1;
      }
      const piece = text.slice(start, end).trim();
      if (piece.length >= 20 || (piece && chunks.at(-1)?.page !== i + 1)) chunks.push({ page: i + 1, text: piece });
      if (end >= text.length) break;
      start = Math.max(end - overlap, start + 1);
    }
  });
  return chunks.map((c, index) => ({ ...c, index }));
}

// ---------------------------------------------------------------------------------------------
// Library

async function loadDocument(user, id) {
  const doc = await Document.findOne({ _id: id, owner: user._id });
  if (!doc) throw new HttpError(404, 'document_not_found', 'That document does not exist');
  return doc;
}

export async function listDocuments(user) {
  const docs = await Document.find({ owner: user._id }).sort({ createdAt: -1 }).lean();
  return { documents: docs.map(serializeDocument), limit: config.documents.maxPerUser };
}

export async function getDocument(user, id) {
  return serializeDocument(await loadDocument(user, id));
}

export async function deleteDocument(user, id) {
  const doc = await loadDocument(user, id);
  await Promise.all([
    DocumentChunk.deleteMany({ document: doc._id }),
    Conversation.updateMany({ documents: doc._id }, { $pull: { documents: doc._id } }),
  ]);
  await Document.deleteOne({ _id: doc._id });
}

// ---------------------------------------------------------------------------------------------
// Attaching to chats (the chat's owner attaches their own documents; room members can ask about them)

async function attachable(user, chatId) {
  const chat = await loadChat(user, chatId, { owner: true });
  if (chat.documents.length >= config.documents.maxPerChat) {
    throw new HttpError(409, 'chat_documents_full', `A chat can use up to ${config.documents.maxPerChat} documents`);
  }
  return chat;
}

export async function attachDocument(user, chatId, documentId) {
  const doc = await loadDocument(user, documentId);
  const chat = await loadChat(user, chatId, { owner: true });
  if (!chat.documents.some((d) => d.equals(doc._id))) {
    await attachable(user, chatId);
    await Conversation.updateOne({ _id: chat._id }, { $addToSet: { documents: doc._id } });
  }
  return chatDocuments(user, chatId);
}

export async function detachDocument(user, chatId, documentId) {
  const chat = await loadChat(user, chatId, { owner: true });
  await Conversation.updateOne({ _id: chat._id }, { $pull: { documents: documentId } });
  return chatDocuments(user, chatId);
}

export async function chatDocuments(user, chatId) {
  const chat = await loadChat(user, chatId);
  const docs = await Document.find({ _id: { $in: chat.documents } }).sort({ createdAt: 1 }).lean();
  return { documents: docs.map(serializeDocument) };
}

// ---------------------------------------------------------------------------------------------
// Upload and processing

export async function uploadDocument(user, file, { chatId } = {}) {
  if (!file) throw new HttpError(400, 'bad_upload', 'Send one file in the form field "file"');
  // What the file really is, from its bytes (a renamed file can't pretend).
  const kind = detectKind(file.buffer, file.originalname || '');
  if (!kind) {
    throw new HttpError(415, 'unsupported_file', 'Lumen can read PDF, Word (.docx), text, Markdown and CSV files, and photos of pages (PNG, JPEG, WebP).');
  }
  if ((await Document.countDocuments({ owner: user._id })) >= config.documents.maxPerUser) {
    throw new HttpError(409, 'documents_full', `You can keep up to ${config.documents.maxPerUser} documents. Delete one to add another.`);
  }
  if (chatId) await attachable(user, chatId);
  const name = (file.originalname || 'document.pdf').replace(/[\\/\r\n\t]/g, ' ').trim().slice(0, 200) || 'document.pdf';
  // Phase K: the file's fingerprint lets answers about the same public file be shared.
  const contentHash = (await import('node:crypto')).createHash('sha256').update(file.buffer).digest('hex');
  const doc = await Document.create({ owner: user._id, name, kind, size: file.size, status: 'processing', contentHash });
  if (chatId) await Conversation.updateOne({ _id: chatId }, { $addToSet: { documents: doc._id } });

  // Reading and embedding can take a while: it finishes in the background ('document:updated').
  const job = processDocument(user, doc, file.buffer)
    .catch((err) => console.warn(`Document ${doc._id} failed: ${err.code ?? ''} ${err.message}`))
    .finally(() => pending.delete(job));
  pending.add(job);
  return serializeDocument(doc);
}

async function finish(doc, fields) {
  doc.set(fields);
  await doc.save();
  for (const listener of listeners) listener({ userId: String(doc.owner), document: serializeDocument(doc) });
}

// A photo of a page: the AI writes out the text it sees (any language), which is then indexed.
async function readImageText(user, buffer) {
  const result = await getProvider().streamChat({
    user,
    fast: true,
    maxOutputTokens: 6000,
    system: 'You transcribe text from images exactly.',
    turns: [{
      role: 'user',
      text: 'Write out all the text in this image exactly as written, in its original language, keeping line breaks, lists and '
        + 'table rows. Do not describe the image or add anything. If there is no readable text, reply with exactly NO_TEXT.',
      media: [{ type: 'image', data: buffer.toString('base64'), mime_type: imageType(buffer) }],
    }],
  });
  return result.text.trim() === 'NO_TEXT' ? '' : result.text;
}

const UNREADABLE = {
  pdf: 'This PDF could not be read. It may be damaged or password-protected.',
  docx: 'This Word file could not be read. It may be damaged, or saved in the old .doc format (save it as .docx).',
  text: 'This text file could not be read.',
  image: 'The AI could not read this image right now. Delete it and try again later.',
};

async function processDocument(user, doc, buffer) {
  const kind = doc.kind ?? 'pdf';
  let pages;
  try {
    if (kind === 'pdf') pages = await extractPages(buffer);
    else if (kind === 'docx') pages = textToPages(docxToText(buffer));
    else if (kind === 'text') pages = textToPages(buffer.toString('utf8').replace(/^\uFEFF/, ''));
    else pages = [await readImageText(user, buffer)].filter((p) => p.trim());
  } catch {
    return finish(doc, { status: 'failed', error: UNREADABLE[kind] });
  }
  if (kind === 'image' && !pages.length) return finish(doc, { status: 'failed', error: 'No readable text was found in this image.' });
  if (pages.length > config.documents.maxPages) {
    return finish(doc, { status: 'failed', pages: pages.length, error: `This PDF has ${pages.length} pages; the limit is ${config.documents.maxPages}.` });
  }
  if (pages.join('').replace(/\s/g, '').length < 20) {
    return finish(doc, {
      status: 'failed',
      pages: pages.length,
      error: kind === 'pdf'
        ? 'This PDF has no selectable text (it may be a scanned image). Send photos of its pages instead and Lumen will read them.'
        : 'This file has almost no text, so there is nothing to search.',
    });
  }
  const chunks = chunkPages(pages);
  const used = await DocumentChunk.countDocuments({ owner: user._id });
  if (used + chunks.length > config.documents.maxChunksPerUser) {
    return finish(doc, { status: 'failed', pages: pages.length, error: 'Your document storage is full. Delete a document to make room.' });
  }
  let vectors;
  try {
    vectors = await embedTexts(chunks.map((c) => `title: ${doc.name} | text: ${c.text}`));
  } catch (err) {
    return finish(doc, { status: 'failed', pages: pages.length, error: `The AI could not index this document right now (${err.message}). Delete it and try again later.` });
  }
  await DocumentChunk.insertMany(chunks.map((c, i) => ({
    document: doc._id, owner: user._id, index: c.index, page: c.page, text: c.text, embedding: vectors[i],
  })));
  return finish(doc, { status: 'ready', pages: pages.length, chunkCount: chunks.length, embeddingModel: config.ai.gemini.embedModel, error: null });
}

// ---------------------------------------------------------------------------------------------
// Finding excerpts for a question

const dot = (a, b) => {
  let s = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) s += a[i] * b[i];
  return s;
};
const norm = (a) => Math.sqrt(dot(a, a)) || 1;

// Returns the best-matching chunks of the chat's ready documents: [{ document, name, page, text, score }].
export async function findExcerpts(chat, question) {
  if (!chat.documents?.length) return [];
  const docs = await Document.find(
    { _id: { $in: chat.documents }, status: 'ready', embeddingModel: config.ai.gemini.embedModel },
    { name: 1, kind: 1 },
  ).lean();
  if (!docs.length) return [];
  const names = new Map(docs.map((d) => [String(d._id), d.name]));
  const units = new Map(docs.map((d) => [String(d._id), d.kind === 'docx' || d.kind === 'text' ? 'part' : 'page']));
  const [query] = await embedTexts([`task: search result | query: ${question.slice(0, 2000)}`]);
  const chunks = await DocumentChunk.find({ document: { $in: docs.map((d) => d._id) } }, { document: 1, page: 1, text: 1, embedding: 1 }).lean();
  const qn = norm(query);
  const scored = chunks
    .map((c) => ({ c, score: dot(query, c.embedding) / (qn * norm(c.embedding)) }))
    .sort((a, b) => b.score - a.score);
  const best = scored[0]?.score ?? 0;
  const picked = [];
  let budget = EXCERPT_BUDGET;
  for (const { c, score } of scored) {
    if (picked.length >= config.documents.topK || score < best - config.documents.scoreWindow) break;
    if (c.text.length > budget) continue;
    budget -= c.text.length;
    picked.push({ document: c.document, name: names.get(String(c.document)), page: c.page, unit: units.get(String(c.document)), text: c.text, score: Number(score.toFixed(3)) });
  }
  return picked;
}

// Excerpts -> citations saved on the reply (one per document page).
export function citationsFrom(excerpts) {
  const seen = new Set();
  const out = [];
  for (const e of excerpts) {
    const key = `${e.document}:${e.page}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ document: e.document, name: e.name, page: e.page, unit: e.unit ?? 'page', snippet: e.text.replace(/\s+/g, ' ').slice(0, 300) });
  }
  return out;
}
