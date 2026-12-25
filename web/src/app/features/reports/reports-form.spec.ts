import {
  GROUPS,
  barPercent,
  categoryRows,
  filenameFromDisposition,
  isRangeValid,
  maxOf,
  monthLabel,
  priorityRows,
  rangeParams,
  rateText,
  resolutionText,
  statusRows,
} from './reports-form';

describe('date range', () => {
  it('accepts empty boxes, one box, and a proper range', () => {
    expect(isRangeValid('', '')).toBe(true);
    expect(isRangeValid('2026-01-01', '')).toBe(true);
    expect(isRangeValid('', '2026-01-01')).toBe(true);
    expect(isRangeValid('2026-01-01', '2026-01-01')).toBe(true);
    expect(isRangeValid('2026-01-01', '2026-06-30')).toBe(true);
  });

  it('refuses an end date before the start date', () => {
    expect(isRangeValid('2026-06-30', '2026-01-01')).toBe(false);
  });

  it('sends only the boxes that are filled in', () => {
    expect(rangeParams('', '')).toEqual({});
    expect(rangeParams('2026-01-01', '')).toEqual({ from: '2026-01-01' });
    expect(rangeParams('2026-01-01', '2026-03-31')).toEqual({ from: '2026-01-01', to: '2026-03-31' });
  });
});

describe('income helpers', () => {
  it('offers the three ways to group income', () => {
    expect(GROUPS.map((g) => g.value)).toEqual(['month', 'property', 'method']);
  });

  it('writes months in words', () => {
    expect(monthLabel('2026-03')).toBe('Mar 2026');
    expect(monthLabel('2025-12')).toBe('Dec 2025');
    expect(monthLabel('2026-13')).toBe('2026-13');
    expect(monthLabel('nonsense')).toBe('nonsense');
  });

  it('sizes bars against the biggest value', () => {
    expect(barPercent(50, 100)).toBe(50);
    expect(barPercent(100, 100)).toBe(100);
    expect(barPercent(1, 300)).toBe(0);
    expect(barPercent(0, 100)).toBe(0);
    expect(barPercent(10, 0)).toBe(0);
    expect(barPercent(-5, 100)).toBe(0);
    expect(barPercent(500, 100)).toBe(100);
    expect(maxOf([3, 9, 4])).toBe(9);
    expect(maxOf([])).toBe(0);
  });

  it('shows a dash when there is no rate', () => {
    expect(rateText(null)).toBe('—');
    expect(rateText(undefined)).toBe('—');
    expect(rateText(87.5)).toBe('87.5%');
    expect(rateText(0)).toBe('0%');
  });
});

describe('maintenance helpers', () => {
  it('describes the average time to fix', () => {
    expect(resolutionText(null)).toBe('No requests resolved in this period');
    expect(resolutionText(0.4)).toBe('Less than a day on average');
    expect(resolutionText(1)).toBe('1 day on average');
    expect(resolutionText(3.5)).toBe('3.5 days on average');
  });

  it('lists only what happened, with names', () => {
    expect(statusRows({ open: 2, assigned: 0, in_progress: 1, resolved: 0 })).toEqual([
      { key: 'open', label: 'Open', count: 2 },
      { key: 'in_progress', label: 'In progress', count: 1 },
    ]);
    expect(priorityRows({ low: 0, medium: 4, urgent: 1 }).map((r) => r.label)).toEqual(['Medium', 'Urgent']);
  });

  it('puts the most common kinds of work first', () => {
    const rows = categoryRows({ plumbing: 1, hvac: 5, electrical: 3, other: 0 });
    expect(rows.map((r) => r.label)).toEqual(['Heating and cooling', 'Electrical', 'Plumbing']);
  });
});

describe('download names', () => {
  it('uses the name the server gives', () => {
    expect(filenameFromDisposition('attachment; filename="rent-roll-2026-06-15.csv"', 'x.csv')).toBe('rent-roll-2026-06-15.csv');
    expect(filenameFromDisposition("attachment; filename*=UTF-8''income-by-month-2026-06-15.csv", 'x.csv')).toBe(
      'income-by-month-2026-06-15.csv',
    );
  });

  it('falls back to our own name, and never allows a path', () => {
    expect(filenameFromDisposition(null, 'report.csv')).toBe('report.csv');
    expect(filenameFromDisposition('attachment', 'report.csv')).toBe('report.csv');
    expect(filenameFromDisposition('attachment; filename="../../evil.csv"', 'report.csv')).toBe('.._.._evil.csv');
  });
});
