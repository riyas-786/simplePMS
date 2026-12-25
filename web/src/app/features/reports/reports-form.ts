import { plural } from '../../core/format';
import type { MaintenanceCategory, MaintenancePriority, MaintenanceStatus } from '../../core/models';
import { categoryLabel, priorityLabel, statusLabel } from '../maintenance/maintenance-form';

// ---- the date range boxes ----
// Both boxes are optional; if both are filled in, "to" must not be before "from".
export const isRangeValid = (from: string, to: string): boolean => !from || !to || to >= from;

export function rangeParams(from: string, to: string): { from?: string; to?: string } {
  const out: { from?: string; to?: string } = {};
  if (from) out.from = from;
  if (to) out.to = to;
  return out;
}

// ---- income ----
export const GROUPS: ReadonlyArray<{ value: 'month' | 'property' | 'method'; label: string }> = [
  { value: 'month', label: 'By month' },
  { value: 'property', label: 'By property' },
  { value: 'method', label: 'By payment method' },
];

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// "2026-03" -> "Mar 2026"
export function monthLabel(key: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec(key);
  if (!m) return key;
  const month = MONTHS[Number(m[2]) - 1];
  return month ? `${month} ${m[1]}` : key;
}

// The width of a bar for `value`, as a whole percentage of the biggest value (never negative, never above 100).
export function barPercent(value: number, max: number): number {
  if (!(max > 0) || !(value > 0)) return 0;
  return Math.min(100, Math.round((value / max) * 100));
}

export const maxOf = (values: readonly number[]): number => values.reduce((m, v) => (v > m ? v : m), 0);

// A percentage the server may leave empty (no invoices that month, say).
export const rateText = (rate: number | null | undefined): string => (rate === null || rate === undefined ? '—' : `${rate}%`);

// ---- maintenance ----
export const resolutionText = (days: number | null): string => {
  if (days === null) return 'No requests resolved in this period';
  if (days < 1) return 'Less than a day on average';
  return `${plural(days, 'day')} on average`;
};

export interface CountRow {
  key: string;
  label: string;
  count: number;
}

const rowsFrom = (counts: Record<string, number>, label: (key: string) => string): CountRow[] =>
  Object.entries(counts)
    .map(([key, count]) => ({ key, label: label(key), count }))
    .filter((r) => r.count > 0);

// Only the kinds that actually occurred, most frequent first (statuses keep their natural order).
export const statusRows = (counts: Record<string, number>): CountRow[] =>
  rowsFrom(counts, (k) => statusLabel(k as MaintenanceStatus));
export const categoryRows = (counts: Record<string, number>): CountRow[] =>
  rowsFrom(counts, (k) => categoryLabel(k as MaintenanceCategory)).sort((a, b) => b.count - a.count);
export const priorityRows = (counts: Record<string, number>): CountRow[] =>
  rowsFrom(counts, (k) => priorityLabel(k as MaintenancePriority));

// ---- downloads ----
// The server names the file in its answer ("rent-roll-2026-06-15.csv"); fall back to our own name if it did not.
export function filenameFromDisposition(header: string | null | undefined, fallback: string): string {
  const match = header ? /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(header) : null;
  const name = match ? decodeURIComponent(match[1]).replace(/[\\/]/g, '_').trim() : '';
  return name || fallback;
}
