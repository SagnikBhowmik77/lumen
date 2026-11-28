// Every kind of timed job the server knows how to run. Imported once at start-up (index.js) and
// by tests; later phases add their kinds here (future messages, queued questions, digests, …).
import { registerJob, scheduleJob } from './jobs.service.js';
import { notify } from './notification.service.js';

// Send someone a notification at a set time (inbox + their devices).
registerJob('notify', async ({ userId, kind = 'reminder', title, body = '', url = '/' }) => {
  await notify(userId, { kind, title, body, url });
});

// Phase H: flashcards or words have come due. Counted when it runs, so a review in between is
// taken into account; then the next reminder is booked.
registerJob('study-due', async ({ userId }) => {
  const { User } = await import('../models/index.js');
  const { dueCounts, scheduleReviewReminder } = await import('./learning.service.js');
  const user = await User.findById(userId, { _id: 1 }).lean();
  if (!user) return;
  const { cards, words } = await dueCounts(user);
  const total = cards + words;
  if (total > 0) {
    await notify(userId, {
      kind: 'study', title: `📚 ${total} to review`,
      body: [cards && `${cards} flashcard${cards > 1 ? 's' : ''}`, words && `${words} word${words > 1 ? 's' : ''}`].filter(Boolean).join(' and ') + ' are due. A few minutes now keeps them fresh.',
      url: '/learn?tab=review',
    });
  }
  await scheduleReviewReminder(user, new Date(Date.now() + 1000));
});

// Phase K: a question queued until the daily limit or the free AI quota resets.
registerJob('queued-question', async ({ id }) => { const { runQueued } = await import('./credits.service.js'); await runQueued(id); });

// Phase J: a room's evening recap (posted only if the room talked today), then the next one.
registerJob('room-recap', async ({ chatId }) => {
  const { recapToday, scheduleRecap } = await import('./roomTools.service.js');
  const { Conversation } = await import('../models/index.js');
  await recapToday(chatId);
  const chat = await Conversation.findById(chatId).lean();
  if (chat) await scheduleRecap(chat);
});

// Phase I: a message booked for later, a sealed letter arriving, the daily digest.
registerJob('future-message', async ({ id }) => { const { deliverFutureMessage } = await import('./time.service.js'); await deliverFutureMessage(id); });
registerJob('letter-deliver', async ({ id }) => { const { deliverLetter } = await import('./time.service.js'); await deliverLetter(id); });
registerJob('daily-digest', async ({ userId }) => { const { runDigest } = await import('./time.service.js'); await runDigest(userId); });

// Removes expired temporary chats every hour, then books its next run.
// Phase O: abuse scan every 15 minutes; scheduled announcements.
registerJob('abuse-scan', async () => {
  const { scanAbuse } = await import('./adminTools.service.js');
  await scanAbuse();
  await scheduleJob('abuse-scan', new Date(Date.now() + 15 * 60_000), {}, { uniqueKey: 'abuse-scan' });
});
// Phase P: a health sample every 5 minutes for the status page.
registerJob('status-sample', async () => {
  const { sampleStatus } = await import('./monitoring.service.js');
  await sampleStatus();
  await scheduleJob('status-sample', new Date(Date.now() + 5 * 60_000), {}, { uniqueKey: 'status-sample' });
});
// Phase R: scheduled prompts and scheduled workflows (each books its own next run).
registerJob('scheduled-prompt', async ({ id }) => { const { runSchedule } = await import('./automation.service.js'); await runSchedule(id); });
registerJob('workflow-run', async ({ id }) => { const { runScheduledWorkflow } = await import('./automation.service.js'); await runScheduledWorkflow(id); });
// Phase T: festival / exam reminders, and the weekly check of official scheme links.
registerJob('india-reminder', async ({ id, n }) => { const { sendIndiaReminder } = await import('./india.service.js'); await sendIndiaReminder({ id, n }); });
registerJob('scheme-links', async () => {
  const { checkSchemeLinks } = await import('./india.service.js');
  await checkSchemeLinks();
  await scheduleJob('scheme-links', new Date(Date.now() + 7 * 86_400_000), {}, { uniqueKey: 'scheme-links' });
});
// Phase U: daily habit reminders and medicine reminders (each books its next one).
registerJob('habit-reminder', async ({ id }) => { const { runHabitReminder } = await import('./life.service.js'); await runHabitReminder({ id }); });
registerJob('medicine-dose', async (payload) => { const { runMedicineDose } = await import('./life.service.js'); await runMedicineDose(payload); });
// Phase W: exam-day reminders (an hour before, time to leave) and the end of exam-day mode.
registerJob('exam-day', async (payload) => { const { runExamDay } = await import('./special.service.js'); await runExamDay(payload); });
registerJob('announce', async ({ id }) => { const { sendAnnouncement } = await import('./adminTools.service.js'); await sendAnnouncement(id); });

registerJob('cleanup-temporary', async () => {
  const { cleanupTemporary } = await import('./chatTools.service.js');
  const { removeUnsentImages } = await import('./upload.service.js');
  await cleanupTemporary();
  // Phase P: chats in the trash for more than 30 days.
  const { purgeExpiredTrash } = await import('./trash.service.js');
  await purgeExpiredTrash();
  // Phase I: memories past their end date.
  const { expireMemories } = await import('./time.service.js');
  await expireMemories();
  await removeUnsentImages();
  await scheduleJob('cleanup-temporary', new Date(Date.now() + 3600_000), {}, { uniqueKey: 'cleanup-temporary' });
});

// Phase Z3: the account deletion someone asked for, once the grace period is over (and not cancelled).
registerJob('account-delete', async ({ userId }) => {
  const { User } = await import('../models/index.js');
  const user = await User.findById(userId, { deletion: 1 }).lean();
  if (!user?.deletion?.deleteAt || new Date(user.deletion.deleteAt) > new Date()) return;
  const { purgeAccount } = await import('./auth.service.js');
  await purgeAccount(user._id);
});
