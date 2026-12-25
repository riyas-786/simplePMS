export interface MonthRow {
  month: string; // "YYYY-MM"
  collected: number;
  billed: number;
}

export type Bar<T extends MonthRow> = T & {
  label: string; // "Mar"
  collectedPct: number;
  billedPct: number;
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// Scales both series against the largest value so bars are comparable.
// Any non-zero value gets at least a sliver of height so it stays visible.
export function buildBars<T extends MonthRow>(rows: T[]): Bar<T>[] {
  const max = Math.max(0, ...rows.flatMap((r) => [r.collected, r.billed]));
  const pct = (v: number): number => (max > 0 && v > 0 ? Math.max(2, Math.round((v / max) * 1000) / 10) : 0);
  return rows.map((r) => ({
    ...r,
    label: MONTHS[Number(r.month.slice(5, 7)) - 1] ?? r.month,
    collectedPct: pct(r.collected),
    billedPct: pct(r.billed),
  }));
}

export function percentChange(current: number, previous: number): number | null {
  if (!(previous > 0)) return null;
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

export function share(part: number, total: number): number {
  return total > 0 ? Math.round((part / total) * 1000) / 10 : 0;
}
