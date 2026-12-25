const DAY_MS = 86_400_000;

// Whole days from today (UTC) to the given date: negative when it is in the past.
export function daysUntil(iso: string, now: Date = new Date()): number {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  const target = Date.UTC(y, m - 1, d);
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return Math.round((target - today) / DAY_MS);
}

// Today as YYYY-MM-DD (UTC, like the server's dates).
export const todayIso = (now: Date = new Date()): string => now.toISOString().slice(0, 10);

// A YYYY-MM-DD date moved forward (or back, with a negative number) by whole days.
export function shiftDays(iso: string, days: number): string {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}
