// Phase W: which special mode is on (kids / elderly = simple / exam), as the server decides it:
// an exam-day mode whose exam is over counts as off.
export function specialMode(settings, now = Date.now()) {
  const s = settings?.special;
  const mode = s?.mode ?? 'off';
  if (mode === 'exam' && !(s.exam?.endsAt && new Date(s.exam.endsAt).getTime() > now)) return 'off';
  return ['kids', 'elderly', 'exam'].includes(mode) ? mode : 'off';
}

// "2 h 15 min", "45 min", "under a minute"
export function untilText(ms) {
  if (ms <= 60_000) return 'under a minute';
  const m = Math.round(ms / 60_000);
  const d = Math.floor(m / 1440);
  const h = Math.floor((m % 1440) / 60);
  const min = m % 60;
  return [d && `${d} d`, h && `${h} h`, !d && min && `${min} min`].filter(Boolean).join(' ');
}

export const KID_STARTERS = ['Why is the sky blue? 🌈', 'Tell me a funny animal fact 🐘', 'Help me with my maths homework ✏️', 'গল্প বলো: একটা ছোট্ট বাঘের গল্প 🐯'];
export const SIMPLE_STARTERS = ['How do I make a video call on WhatsApp?', 'Is this message a scam? I got an SMS about my bank KYC', 'কীভাবে ফোনের লেখা বড় করব?', 'मुझे आज की मुख्य ख़बरें आसान शब्दों में बताओ'];

// The suggestion cards on an empty chat in kids or simple mode (null: the usual ones).
export function startersFor(settings) {
  const mode = specialMode(settings);
  const list = mode === 'kids' ? KID_STARTERS : mode === 'elderly' ? SIMPLE_STARTERS : null;
  return list ? list.map((text) => ({ kind: 'prompt', text })) : null;
}
