// All school dates and times are in India time, whatever the server's clock zone.
const TZ = 'Asia/Kolkata';

const parts = (d, opts) => Object.fromEntries(
  new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hourCycle: 'h23', ...opts })
    .formatToParts(d).map((p) => [p.type, p.value]),
);

/** YYYY-MM-DD in India for the given instant. */
export function todayIST(now = new Date()) {
  const p = parts(now, { year: 'numeric', month: '2-digit', day: '2-digit' });
  return `${p.year}-${p.month}-${p.day}`;
}

/** HH:MM in India for the given instant. */
export function timeIST(now = new Date()) {
  const p = parts(now, { hour: '2-digit', minute: '2-digit' });
  return `${p.hour}:${p.minute}`;
}

/** Adds whole days to a YYYY-MM-DD date. */
export function addDays(date, n) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Days from a to b (b - a), both YYYY-MM-DD. */
export function daysBetween(a, b) {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

/** "15 Jan" / "15 Jan 2027" for messages. */
export function prettyDate(date, withYear = false) {
  if (!date) return '';
  const d = new Date(`${date}T00:00:00Z`);
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', ...(withYear ? { year: 'numeric' } : {}), timeZone: 'UTC' });
}

export const rupees = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;
