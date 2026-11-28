// Images in chat: upload (checked by their bytes, not their name), signed links so the browser can
// show them in <img> tags without the login token, and loading them for the AI.
import crypto from 'node:crypto';
import { config } from '../config.js';
import { HttpError } from '../errors.js';
import { Upload } from '../models/index.js';
import { imageType } from './fileText.js';

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_IMAGES_PER_MESSAGE = 4;
const MAX_STORED_PER_USER = 300;

export { checkSignature, signedUrl } from '../uploadLinks.js';
import { signedUrl } from '../uploadLinks.js';

export async function saveImage(user, file) {
  if (!file) throw new HttpError(400, 'bad_upload', 'Send one image in the form field "file"');
  const mime = imageType(file.buffer);
  if (!mime) throw new HttpError(415, 'not_an_image', 'Only PNG, JPEG, WebP and GIF images can be sent');
  if (file.size > MAX_IMAGE_BYTES) throw new HttpError(413, 'image_too_large', 'Images can be at most 5 MB');
  if (await Upload.countDocuments({ owner: user._id }) >= MAX_STORED_PER_USER) {
    throw new HttpError(409, 'uploads_full', `You can keep up to ${MAX_STORED_PER_USER} images. Delete some chats with images first.`);
  }
  const name = (file.originalname || 'image').replace(/[\\/\r\n\t]/g, ' ').trim().slice(0, 120) || 'image';
  const up = await Upload.create({ owner: user._id, name, mime, size: file.size, data: file.buffer });
  return { id: String(up._id), name, mime, size: up.size, url: signedUrl(up._id) };
}

// The sender's own images, not yet sent anywhere else: claimed for this chat.
export async function claimImages(user, chatId, ids = []) {
  if (!ids.length) return [];
  if (ids.length > MAX_IMAGES_PER_MESSAGE) throw new HttpError(400, 'too_many_images', `At most ${MAX_IMAGES_PER_MESSAGE} images per message`);
  const rows = await Upload.find({ _id: { $in: ids }, owner: user._id, purpose: { $in: ['chat', 'generated'] }, mime: /^image\//, $or: [{ conversation: null }, { conversation: chatId }] }, { name: 1, mime: 1 }).lean();
  if (rows.length !== new Set(ids.map(String)).size) throw new HttpError(404, 'image_not_found', 'One of the images is missing; attach it again');
  await Upload.updateMany({ _id: { $in: rows.map((r) => r._id) } }, { $set: { conversation: chatId } });
  return rows.map((r) => ({ upload: r._id, name: r.name, mime: r.mime }));
}

// Images of a message as the AI receives them.
export async function imageMedia(images = []) {
  if (!images.length) return [];
  const rows = await Upload.find({ _id: { $in: images.map((i) => i.upload) } }).select('+data').lean();
  const byId = new Map(rows.map((r) => [String(r._id), r]));
  return images.map((i) => byId.get(String(i.upload))).filter(Boolean)
    .map((r) => ({ type: 'image', data: Buffer.from(r.data.buffer ?? r.data).toString('base64'), mime_type: r.mime }));
}

export async function readImage(id) {
  const row = await Upload.findById(id).select('+data').lean();
  if (!row) throw new HttpError(404, 'image_not_found', 'That image does not exist');
  return { mime: row.mime, data: Buffer.from(row.data.buffer ?? row.data) };
}

// Images picked but never sent, after a day.
export async function removeUnsentImages(now = new Date()) {
  const res = await Upload.deleteMany({ conversation: null, purpose: 'chat', createdAt: { $lt: new Date(now.getTime() - 24 * 3600_000) } });
  return res.deletedCount;
}
