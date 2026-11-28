// Phase N: community.
//   Prompt gallery: people publish good prompts; others upvote them, use them, save them as their
//   own slash prompts. Admins can hide one.
//   Achievement badges: earned from what people really did (checked from their data, never faked).
//   "What's new": short release notes; each person sees the ones published since they last looked.
//   Feature-idea board: ideas with votes; admins set a status and a reply, and voters are told.
import { HttpError } from '../errors.js';
import {
  Badge, Conversation, CreditEntry, Deck, FeatureIdea, Feedback, GalleryPrompt, Persona, Quiz, StudySession, Usage, User, WhatsNew,
} from '../models/index.js';
import { notify } from './notification.service.js';

const isAdmin = (user) => user.role === 'admin';

// ---------------------------------------------------------------------------------------------
// Prompt gallery

const serializePrompt = (p, me) => ({
  id: String(p._id), title: p.title, text: p.text, category: p.category, votes: p.voteCount, uses: p.uses,
  author: p.author?.name ? p.author.name.split(' ')[0] : 'Someone', mine: String(p.author?._id ?? p.author) === String(me._id),
  voted: (p.votes ?? []).some((v) => String(v) === String(me._id)), hidden: Boolean(p.hidden), createdAt: p.createdAt,
});

export async function listGallery(user, { sort = 'top', category, q } = {}) {
  const filter = { hidden: false, ...(category && { category }), ...(q && { $text: { $search: q } }) };
  const rows = await GalleryPrompt.find(filter).sort(sort === 'new' ? { createdAt: -1 } : { voteCount: -1, uses: -1, createdAt: -1 }).limit(60).populate('author', 'name').lean();
  return rows.map((p) => serializePrompt(p, user));
}

export async function publishPrompt(user, { title, text, category }) {
  const since = new Date(Date.now() - 86_400_000);
  if (await GalleryPrompt.countDocuments({ author: user._id, createdAt: { $gt: since } }) >= 10) throw new HttpError(429, 'too_many', 'You can share up to 10 prompts a day');
  if (await GalleryPrompt.exists({ text })) throw new HttpError(409, 'already_shared', 'That prompt is already in the gallery');
  const p = await GalleryPrompt.create({ author: user._id, title, text, category });
  return serializePrompt(await p.populate('author', 'name'), user);
}

export async function votePrompt(user, id) {
  const p = await GalleryPrompt.findOne({ _id: id, hidden: false });
  if (!p) throw new HttpError(404, 'prompt_not_found', 'That prompt is not in the gallery');
  if (String(p.author) === String(user._id)) throw new HttpError(400, 'own_prompt', 'You cannot vote for your own prompt');
  const had = p.votes.some((v) => String(v) === String(user._id));
  p.votes = had ? p.votes.filter((v) => String(v) !== String(user._id)) : [...p.votes, user._id];
  p.voteCount = p.votes.length;
  await p.save();
  return serializePrompt(await p.populate('author', 'name'), user);
}

export async function usePrompt(user, id) {
  const p = await GalleryPrompt.findOneAndUpdate({ _id: id, hidden: false }, { $inc: { uses: 1 } }, { returnDocument: 'after' }).populate('author', 'name');
  if (!p) throw new HttpError(404, 'prompt_not_found', 'That prompt is not in the gallery');
  return serializePrompt(p, user);
}

export async function removePrompt(user, id, { hide = false } = {}) {
  const p = await GalleryPrompt.findById(id);
  if (!p) throw new HttpError(404, 'prompt_not_found', 'That prompt is not in the gallery');
  if (hide) {
    if (!isAdmin(user)) throw new HttpError(403, 'admin_only', 'Only admins can hide prompts');
    p.hidden = true;
    await p.save();
    return;
  }
  if (String(p.author) !== String(user._id) && !isAdmin(user)) throw new HttpError(403, 'not_yours', 'You can delete only your own prompts');
  await p.deleteOne();
}

// ---------------------------------------------------------------------------------------------
// Achievement badges

const days = (n) => n * 86_400_000;
export const BADGES = [
  { key: 'first_chat', emoji: '💬', name: 'First words', how: 'Start your first chat', check: async (u) => (await Conversation.countDocuments({ owner: u._id })) >= 1 },
  { key: 'chatter_10', emoji: '🗣️', name: 'Chatterbox', how: 'Start 10 chats', check: async (u) => (await Conversation.countDocuments({ owner: u._id })) >= 10 },
  { key: 'messages_100', emoji: '💯', name: 'Century', how: 'Send 100 messages', check: async (u) => ((await Usage.aggregate([{ $match: { user: u._id } }, { $group: { _id: null, n: { $sum: '$messages' } } }]))[0]?.n ?? 0) >= 100 },
  {
    key: 'streak_7', emoji: '🔥', name: 'Week streak', how: 'Use Lumen 7 days in a row',
    check: async (u) => {
      const rows = await Usage.find({ user: u._id, messages: { $gt: 0 } }, { day: 1 }).sort({ day: -1 }).limit(60).lean();
      const set = new Set(rows.map((r) => r.day));
      let best = 0;
      for (const r of rows) {
        let n = 0;
        let d = new Date(`${r.day}T12:00:00Z`);
        while (set.has(d.toISOString().slice(0, 10))) { n++; d = new Date(d.getTime() - days(1)); }
        best = Math.max(best, n);
      }
      return best >= 7;
    },
  },
  { key: 'first_deck', emoji: '🃏', name: 'Card maker', how: 'Make a flashcard deck', check: async (u) => Boolean(await Deck.exists({ owner: u._id })) },
  {
    key: 'quiz_ace', emoji: '🏆', name: 'Quiz ace', how: 'Get every answer right in a quiz',
    check: async (u) => (await Quiz.aggregate([{ $match: { owner: u._id } }, { $unwind: '$attempts' }, { $match: { $expr: { $eq: ['$attempts.score', { $size: '$questions' }] } } }, { $limit: 1 }])).length > 0,
  },
  { key: 'focus_10', emoji: '🎯', name: 'Deep focus', how: 'Finish 10 focus sessions', check: async (u) => (await StudySession.countDocuments({ owner: u._id })) >= 10 },
  { key: 'room_host', emoji: '👥', name: 'Host', how: 'Have someone join your room', check: async (u) => Boolean(await Conversation.exists({ owner: u._id, 'room.enabled': true, 'room.members.0': { $exists: true } })) },
  { key: 'persona_creator', emoji: '🎭', name: 'Character creator', how: 'Make a persona', check: async (u) => Boolean(await Persona.exists({ owner: u._id })) },
  { key: 'helpful', emoji: '🙏', name: 'Helpful', how: 'Write 5 feedback comments on replies', check: async (u) => (await Feedback.countDocuments({ user: u._id, comment: { $regex: /\S{3}/ } })) >= 5 },
  { key: 'referrer', emoji: '🤝', name: 'Bring a friend', how: 'A friend joins with your link', check: async (u) => Boolean(await CreditEntry.exists({ user: u._id, reason: 'referral' })) },
  { key: 'gallery_star', emoji: '⭐', name: 'Prompt star', how: 'A prompt you shared gets 5 votes', check: async (u) => Boolean(await GalleryPrompt.exists({ author: u._id, voteCount: { $gte: 5 } })) },
];

// Checks every badge not yet earned, saves new ones and tells the person once.
export async function badgesFor(user) {
  const have = new Map((await Badge.find({ user: user._id }).lean()).map((b) => [b.key, b.earnedAt]));
  const fresh = [];
  for (const b of BADGES) {
    if (have.has(b.key)) continue;
    if (await b.check(user)) {
      try {
        const row = await Badge.create({ user: user._id, key: b.key });
        have.set(b.key, row.earnedAt);
        fresh.push(b);
      } catch (err) { if (err.code !== 11000) throw err; }
    }
  }
  if (fresh.length) {
    await notify(user._id, { kind: 'badge', title: `🏅 New badge${fresh.length > 1 ? 's' : ''}: ${fresh.map((b) => `${b.emoji} ${b.name}`).join(', ')}`, body: fresh.map((b) => b.how).join(' · '), url: '/community?tab=badges' });
  }
  return {
    badges: BADGES.map((b) => ({ key: b.key, emoji: b.emoji, name: b.name, how: b.how, earned: have.has(b.key), earnedAt: have.get(b.key) ?? null })),
    newlyEarned: fresh.map((b) => b.key),
  };
}

// ---------------------------------------------------------------------------------------------
// What's new

// Release notes that ship with the app (true to what was built), plus notes admins publish.
const BUILT_IN = [
  { id: 'n-2026-11-25-community', title: 'Prompt gallery, badges and a feature board', body: 'Share your best prompts and upvote others, earn badges for what you do, and suggest features. Developers: personal API keys and Discord/Slack summaries.', publishedAt: '2026-11-25T05:00:00+05:30' },
  { id: 'n-2026-11-25-look', title: 'Make Lumen yours', body: 'Accent colours, wallpapers, festival themes, a bigger text option, an easy-reading font, your own greeting and a picture for Lumen. Plus high contrast, reduced motion and large touch targets.', publishedAt: '2026-11-25T02:00:00+05:30' },
  { id: 'n-2026-11-25-security', title: 'Passkeys and two-factor sign-in', body: 'Sign in with a passkey, protect your account with an authenticator app, see every signed-in device, and let a parent or teacher manage a child\'s account.', publishedAt: '2026-11-24T23:00:00+05:30' },
  { id: 'n-2026-11-24-rooms', title: 'Better group rooms', body: 'Lumen answers only when @mentioned (if the host wants), catch-up summaries, a decision helper with polls, shared to-dos, a bill splitter and anonymous questions.', publishedAt: '2026-11-24T20:00:00+05:30' },
];

export async function whatsNew(user) {
  const extra = await WhatsNew.find({}).sort({ publishedAt: -1 }).limit(20).lean();
  const all = [
    ...extra.map((w) => ({ id: String(w._id), title: w.title, body: w.body, publishedAt: w.publishedAt })),
    ...BUILT_IN.map((w) => ({ ...w, publishedAt: new Date(w.publishedAt) })),
  ].sort((a, b) => new Date(b.publishedAt) - new Date(a.publishedAt));
  const fresh = await User.findById(user._id, { whatsNewSeenAt: 1, createdAt: 1 }).lean();
  // New accounts start "caught up": only notes published after they joined are new to them.
  const since = new Date(Math.max(new Date(fresh?.whatsNewSeenAt ?? 0).getTime(), new Date(fresh?.createdAt ?? 0).getTime()));
  return { entries: all, unseen: all.filter((e) => new Date(e.publishedAt) > since).map((e) => e.id) };
}

export async function markWhatsNewSeen(user) {
  await User.updateOne({ _id: user._id }, { $set: { whatsNewSeenAt: new Date() } });
}

export async function publishWhatsNew({ title, body }) {
  const w = await WhatsNew.create({ title, body });
  return { id: String(w._id), title: w.title, body: w.body, publishedAt: w.publishedAt };
}

// ---------------------------------------------------------------------------------------------
// Feature-idea board

const serializeIdea = (i, me) => ({
  id: String(i._id), title: i.title, details: i.details, status: i.status, votes: i.voteCount, adminReply: i.adminReply,
  author: i.author?.name ? i.author.name.split(' ')[0] : 'Someone', mine: String(i.author?._id ?? i.author) === String(me._id),
  voted: (i.votes ?? []).some((v) => String(v) === String(me._id)), createdAt: i.createdAt,
});

export async function listIdeas(user, { sort = 'top', status } = {}) {
  const rows = await FeatureIdea.find(status ? { status } : {}).sort(sort === 'new' ? { createdAt: -1 } : { voteCount: -1, createdAt: -1 }).limit(100).populate('author', 'name').lean();
  return rows.map((i) => serializeIdea(i, user));
}

export async function addIdea(user, { title, details = '' }) {
  if (await FeatureIdea.countDocuments({ author: user._id, createdAt: { $gt: new Date(Date.now() - 86_400_000) } }) >= 5) throw new HttpError(429, 'too_many', 'You can post up to 5 ideas a day');
  const i = await FeatureIdea.create({ author: user._id, title, details, votes: [user._id], voteCount: 1 });
  return serializeIdea(await i.populate('author', 'name'), user);
}

export async function voteIdea(user, id) {
  const i = await FeatureIdea.findById(id);
  if (!i) throw new HttpError(404, 'idea_not_found', 'That idea does not exist');
  const had = i.votes.some((v) => String(v) === String(user._id));
  i.votes = had ? i.votes.filter((v) => String(v) !== String(user._id)) : [...i.votes, user._id];
  i.voteCount = i.votes.length;
  await i.save();
  return serializeIdea(await i.populate('author', 'name'), user);
}

const STATUS_TEXT = { open: 'is open again', planned: 'is planned', in_progress: 'is being built', done: 'is done', declined: 'was declined' };
export async function setIdeaStatus(admin, id, { status, adminReply = '' }) {
  const i = await FeatureIdea.findByIdAndUpdate(id, { $set: { status, adminReply } }, { returnDocument: 'after' });
  if (!i) throw new HttpError(404, 'idea_not_found', 'That idea does not exist');
  const people = [...new Set([String(i.author), ...i.votes.map(String)])];
  await Promise.all(people.map((p) => notify(p, { kind: 'idea', title: `💡 “${i.title}” ${STATUS_TEXT[status]}`, body: adminReply.slice(0, 200), url: '/community?tab=ideas' })));
  return serializeIdea(await i.populate('author', 'name'), admin);
}

export async function removeCommunityData(userId) {
  await Promise.all([Badge.deleteMany({ user: userId }), GalleryPrompt.deleteMany({ author: userId }), FeatureIdea.deleteMany({ author: userId })]);
  await GalleryPrompt.updateMany({ votes: userId }, { $pull: { votes: userId }, $inc: { voteCount: -1 } });
  await FeatureIdea.updateMany({ votes: userId }, { $pull: { votes: userId }, $inc: { voteCount: -1 } });
}
