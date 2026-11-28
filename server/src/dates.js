// Calendar days in the app's time zone (default Asia/Kolkata), as 'YYYY-MM-DD' strings.

const partsIn = (date, timeZone) => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(date);
  return Object.fromEntries(parts.filter((p) => p.type !== 'literal').map((p) => [p.type, Number(p.value)]));
};

export function dayIn(date, timeZone) {
  const p = partsIn(date, timeZone);
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

// Minutes the zone is ahead of UTC at that moment (IST = 330).
function offsetMinutes(date, timeZone) {
  const p = partsIn(date, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return Math.round((asUtc - Math.floor(date.getTime() / 1000) * 1000) / 60000);
}

// The moment the next calendar day starts in that zone (when the daily limit resets).
export function nextMidnight(date, timeZone) {
  const p = partsIn(date, timeZone);
  const guess = Date.UTC(p.year, p.month - 1, p.day + 1);
  return new Date(guess - offsetMinutes(new Date(guess), timeZone) * 60000);
}

// "Monday, 23 November 2026" for the system prompt.
export function longDate(date, timeZone) {
  return new Intl.DateTimeFormat('en-GB', { timeZone, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(date);
}
