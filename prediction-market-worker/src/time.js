// Asia/Hong_Kong has no daylight-saving time. Midnight there is 16:00 UTC
// the previous calendar day. Week boundaries use the civil date in that zone
// and start on Monday.

const WEEKDAY_INDEX = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

export function hongKongParts(date) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Hong_Kong",
    weekday: "short",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const out = {};
  for (const part of parts) out[part.type] = part.value;
  return out;
}

export function hongKongWeekStart(date = new Date()) {
  const parts = hongKongParts(date);
  const weekday = WEEKDAY_INDEX[parts.weekday];
  if (weekday === undefined) throw new Error("Could not read the Hong Kong weekday.");
  const utc = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day));
  const monday = utc - ((weekday + 6) % 7) * 86400000;
  return new Date(monday).toISOString().slice(0, 10);
}

export function hongKongDayStart(isoDate) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return null;
  const [year, month, day] = isoDate.split("-").map(Number);
  const start = Date.UTC(year, month - 1, day) - 8 * 60 * 60 * 1000;
  return new Date(start).toISOString();
}

export function addDays(iso, days) {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  return new Date(ms + days * 86400000).toISOString();
}

export function normalizeTime(value) {
  if (typeof value !== "string" || !value.trim()) return null;
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) return null;
  return new Date(ms).toISOString();
}

export function earlier(left, right) {
  if (!left) return right || null;
  if (!right) return left;
  return left < right ? left : right;
}

export function later(left, right) {
  if (!left) return right || null;
  if (!right) return left;
  return left > right ? left : right;
}
