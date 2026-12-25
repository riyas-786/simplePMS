import { currencyFormatter, formatDate, formatWhen, plural } from './format';

describe('currencyFormatter', () => {
  it('does not throw on a broken currency code, and still shows the number', () => {
    expect(currencyFormatter('??')(1500)).toContain('1');
    expect(currencyFormatter(null)(5)).toContain('5');
  });

  it('shows cents only when asked to', () => {
    expect(currencyFormatter('USD')(12.6)).toContain('13');
    expect(currencyFormatter('USD', { maxDecimals: 2 })(12.6)).toContain('12');
  });

  it('plural still works from here', () => {
    expect(plural(2, 'unit')).toBe('2 units');
  });
});

describe('formatDate', () => {
  it('shows the stored calendar day, never the day before', () => {
    const text = formatDate('2026-01-01T00:00:00.000Z');
    expect(text).toContain('2026');
    expect(text.includes('2025')).toBe(false);
  });

  it('is empty for missing or broken dates', () => {
    expect(formatDate(null)).toBe('');
    expect(formatDate(undefined)).toBe('');
    expect(formatDate('not a date')).toBe('');
  });
});

describe('formatWhen', () => {
  it('shows a typed-in date as the same calendar day it was entered', () => {
    expect(formatWhen('2026-01-01T00:00:00.000Z')).toBe(formatDate('2026-01-01T00:00:00.000Z'));
    expect(formatWhen('2026-01-01T00:00:00.000Z').includes('2025')).toBe(false);
  });

  it('shows a real moment as a date, and is empty for missing or broken values', () => {
    expect(formatWhen('2026-06-15T10:30:00.000Z')).toContain('2026');
    expect(formatWhen(null)).toBe('');
    expect(formatWhen('nonsense')).toBe('');
  });
});
