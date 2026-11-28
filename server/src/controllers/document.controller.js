import * as documents from '../services/document.service.js';

export async function list(req, res) {
  res.json(await documents.listDocuments(req.user));
}

// multipart/form-data: file (the PDF), optional chatId to attach it to straight away.
// Answers 202 while the document is read and indexed in the background.
export async function upload(req, res) {
  const doc = await documents.uploadDocument(req.user, req.file, { chatId: req.valid.body.chatId });
  res.status(202).json({ document: doc });
}

export async function get(req, res) {
  res.json({ document: await documents.getDocument(req.user, req.valid.params.id) });
}

export async function remove(req, res) {
  await documents.deleteDocument(req.user, req.valid.params.id);
  res.status(204).end();
}

export async function forChat(req, res) {
  res.json(await documents.chatDocuments(req.user, req.valid.params.id));
}

export async function attach(req, res) {
  res.json(await documents.attachDocument(req.user, req.valid.params.id, req.valid.body.documentId));
}

export async function detach(req, res) {
  res.json(await documents.detachDocument(req.user, req.valid.params.id, req.valid.params.documentId));
}
