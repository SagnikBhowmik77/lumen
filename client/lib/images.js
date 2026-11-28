'use client';
// Images to send in chat: shrunk in the browser first (phone photos are often 4–12 MB; the AI does
// not need more than ~1600 px), then uploaded. GIFs are sent as they are.
import { API_URL, api } from './api';

const MAX_SIDE = 1600;
export const isImageFile = (file) => /^image\/(png|jpeg|webp|gif)$/.test(file.type) || /\.(png|jpe?g|webp|gif)$/i.test(file.name);
export const imageUrl = (url) => (url?.startsWith('/') ? `${API_URL}${url}` : url);

async function shrink(file) {
  if (file.type === 'image/gif') return file;
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) return file;
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  if (scale === 1 && file.size < 1.5 * 1024 * 1024) return file;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
  return blob ? new File([blob], file.name.replace(/\.\w+$/, '.jpg'), { type: 'image/jpeg' }) : file;
}

// -> { id, name, mime, size, url }
export async function uploadImage(file) {
  const small = await shrink(file);
  if (small.size > 5 * 1024 * 1024) throw new Error(`${file.name} is too large even after shrinking (5 MB at most)`);
  const form = new FormData();
  form.append('file', small, small.name || 'image');
  const r = await api('/api/uploads', { method: 'POST', form });
  return r.upload;
}
