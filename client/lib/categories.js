// Chat categories (the server's list comes from GET /api/ai/options; these add a label and icon).
export const CATEGORY_LABELS = {
  general: ['💬', 'General'],
  casual: ['☕', 'Casual'],
  professional: ['💼', 'Work'],
  creative: ['🎨', 'Creative'],
  study: ['📚', 'Study'],
};
export const categoryLabel = (c) => (CATEGORY_LABELS[c] ? CATEGORY_LABELS[c].join(' ') : c);

// Phase Q: colours people can give their tags (Second brain → Tags & settings).
export const TAG_COLORS = { red: 'bg-red-500', orange: 'bg-orange-500', amber: 'bg-amber-500', green: 'bg-green-500', teal: 'bg-teal-500', sky: 'bg-sky-500', violet: 'bg-violet-500', pink: 'bg-pink-500', stone: 'bg-stone-500' };
