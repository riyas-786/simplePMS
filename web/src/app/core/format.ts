export const plural = (count: number, one: string, many = `${one}s`): string =>
  `${count} ${count === 1 ? one : many}`;

// Currency formatting that never throws on an odd currency code. Whole amounts by default;
// pass { maxDecimals: 2 } where cents matter (rents, prices).
export function currencyFormatter(
  currency: string | null | undefined,
  options: { maxDecimals?: number } = {},
): (value: number) => string {
  const maximumFractionDigits = options.maxDecimals ?? 0;
  try {
    const fmt = new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency: currency || 'USD',
      minimumFractionDigits: 0,
      maximumFractionDigits,
    });
    return (value) => fmt.format(value);
  } catch {
    const fmt = new Intl.NumberFormat(undefined, { maximumFractionDigits });
    return (value) => `${currency ?? ''} ${fmt.format(value)}`.trim();
  }
}

// A date that the server stores as midnight UTC ("2026-03-05T00:00:00.000Z"), shown as that same calendar day
// in any time zone. (Showing it in local time would give the previous day west of Greenwich.)
export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' }).format(date);
}

// For a payment's date. A date typed in by a person is stored as midnight UTC and shows as that calendar day.
// A payment recorded "now" is a real moment, and shows as the day it was on the wall clock here.
export function formatWhen(iso: string | null | undefined): string {
  if (!iso) return '';
  if (iso.endsWith('T00:00:00.000Z')) return formatDate(iso);
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(date);
}
