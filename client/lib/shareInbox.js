// Phase P: "Share to Lumen" from the phone's share menu. The installed app is a share target
// (app/manifest.js). The service worker receives the shared text / link / image, keeps an image in
// the Cache Storage for a moment, and opens /share-target, which hands it to a new chat here.
let pending = null;

export function putShared(share) { pending = share; }
// Taken once by the new-chat screen.
export function takeShared() { const p = pending; pending = null; return p; }

export const SHARE_CACHE = 'lumen-share';

// The text the new chat starts with: what was shared, the title, and the link.
export function sharedText({ title = '', text = '', url = '' }) {
  const parts = [];
  if (title && !text.includes(title)) parts.push(title.trim());
  if (text) parts.push(text.trim());
  if (url && !text.includes(url)) parts.push(url.trim());
  return parts.filter(Boolean).join('\n');
}
