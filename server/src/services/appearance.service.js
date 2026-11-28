// Phase M: personalisation. A bot avatar or wallpaper uploaded as an image is kept (not cleaned
// up like images that were never sent), its address is signed for the app, and the suggested
// prompts on an empty chat come from the person's own use of Lumen (no AI request).
import { HttpError } from '../errors.js';
import { Conversation, SavedPrompt, Upload, User } from '../models/index.js';
import { signedUrl } from './upload.service.js';

// An uploaded image chosen as the bot avatar or the wallpaper: it must be the person's own, not
// already sent in a chat; it is marked so the hourly clean-up of unsent images leaves it.
export async function claimUpload(user, id, purpose) {
  if (!id) return null;
  const up = await Upload.findOne({ _id: id, owner: user._id, $or: [{ conversation: null }, { purpose }] });
  if (!up) throw new HttpError(404, 'image_not_found', 'That image is missing; upload it again');
  up.purpose = purpose;
  await up.save();
  // The previous image for this purpose is no longer needed.
  await Upload.deleteMany({ owner: user._id, purpose, _id: { $ne: up._id } });
  return up._id;
}

export async function mediaFor(user) {
  const fresh = await User.findById(user._id, { settings: 1 }).lean();
  const a = fresh?.settings?.botAvatar;
  const w = fresh?.settings?.appearance;
  return {
    avatarUrl: a?.kind === 'image' && a.upload ? signedUrl(a.upload) : null,
    wallpaperUrl: w?.wallpaper === 'custom' && w.wallpaperUpload ? signedUrl(w.wallpaperUpload) : null,
  };
}

const DEFAULTS = [
  'Explain recursion with a simple example', 'Plan a 3-day trip to Darjeeling', 'বাংলায় একটা ছোট গল্প লেখো', 'Help me write a polite leave application',
];

// Up to 6 suggestions for an empty chat: go back to recent chats, review what is due, a prompt
// that fits what the person uses Lumen for, their newest slash prompt, then general ones.
export async function startersFor(user) {
  // Phase Z1: chips the person chose replace Lumen's suggestions.
  const own = user.settings?.home?.chips ?? [];
  if (own.length) return own.slice(0, 8).map((text) => ({ kind: 'prompt', text }));
  const out = [];
  const recent = await Conversation.find({ owner: user._id, temporary: false, deletedAt: null, 'threadOf.chat': null, title: { $ne: 'New chat' } }, { title: 1, category: 1 })
    .sort({ lastMessageAt: -1 }).limit(20).lean();
  for (const c of recent.slice(0, 2)) out.push({ kind: 'open', text: `↩ Back to “${c.title}”`, chatId: String(c._id) });
  try {
    const { dueCounts } = await import('./learning.service.js');
    const due = await dueCounts(user);
    if (due.cards + due.words > 0) out.push({ kind: 'link', text: `🔁 Review ${due.cards + due.words} due card${due.cards + due.words > 1 ? 's' : ''}`, url: '/learn?tab=review' });
  } catch { /* learning switched off */ }
  // What they use Lumen for most decides one ready-made prompt.
  const counts = {};
  for (const c of recent) counts[c.category] = (counts[c.category] ?? 0) + 1;
  const top = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0];
  const study = recent.find((c) => c.category === 'study');
  const byCategory = {
    study: study ? `Quiz me with 5 questions on ${study.title}` : 'Make me a revision plan for my next exam',
    professional: 'Help me write a clear, polite email to my manager',
    creative: 'Give me three fresh ideas for a short story',
    casual: 'Suggest something fun to do this weekend in my city',
    general: null,
  };
  if (top && byCategory[top]) out.push({ kind: 'prompt', text: byCategory[top] });
  const saved = await SavedPrompt.findOne({ user: user._id }).sort({ createdAt: -1 }).lean();
  if (saved) out.push({ kind: 'prompt', text: saved.text, label: `/${saved.command}` });
  for (const d of DEFAULTS) if (out.filter((x) => x.kind === 'prompt').length < 4 && !out.some((x) => x.text === d)) out.push({ kind: 'prompt', text: d });
  return out.slice(0, 7);
}
