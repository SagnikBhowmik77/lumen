// Counts how often each feature is used, per IST day and person, for the admin "which features do
// people use" table. Only counts: no message text or other content is stored.
import { config } from '../config.js';
import { dayIn } from '../dates.js';
import { FeatureUsage } from '../models/index.js';

// Features the app itself reports (things that happen only in the browser, like voice).
export const CLIENT_FEATURES = ['voice_input', 'read_aloud', 'copy_reply', 'search', 'push_enabled', 'install_app', 'hands_free', 'mixed_voice'];

// Never throws: stats must not break the thing being counted.
export function trackFeature(user, feature) {
  if (!user?._id) return Promise.resolve();
  const day = dayIn(new Date(), config.timeZone);
  return FeatureUsage.updateOne({ day, feature, user: user._id }, { $inc: { count: 1 } }, { upsert: true })
    .catch((err) => { if (err.code !== 11000) console.warn(`Feature stats: ${err.message}`); });
}

// Per feature over the last `days` days: total uses, people, and uses today.
export async function featureStats({ days = 14 } = {}) {
  const today = dayIn(new Date(), config.timeZone);
  const from = dayIn(new Date(Date.now() - (days - 1) * 24 * 3600 * 1000), config.timeZone);
  const features = await FeatureUsage.aggregate([
    { $match: { day: { $gte: from, $lte: today } } },
    {
      $group: {
        _id: '$feature',
        uses: { $sum: '$count' },
        people: { $addToSet: '$user' },
        today: { $sum: { $cond: [{ $eq: ['$day', today] }, '$count', 0] } },
      },
    },
    { $project: { _id: 0, feature: '$_id', uses: 1, today: 1, people: { $size: '$people' } } },
    { $sort: { uses: -1, feature: 1 } },
  ]);
  return { range: { from, to: today, days }, features };
}
