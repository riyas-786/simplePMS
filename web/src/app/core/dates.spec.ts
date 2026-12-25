import { daysUntil, shiftDays, todayIso } from './dates';

describe('dates', () => {
  it('counts whole days from today, in UTC', () => {
    const now = new Date('2026-06-15T23:30:00.000Z');
    expect(daysUntil('2026-06-15', now)).toBe(0);
    expect(daysUntil('2026-06-25T00:00:00.000Z', now)).toBe(10);
    expect(daysUntil('2026-06-12', now)).toBe(-3);
  });

  it('gives today as YYYY-MM-DD', () => {
    expect(todayIso(new Date('2026-06-15T23:30:00.000Z'))).toBe('2026-06-15');
  });

  it('moves a date by whole days across month and year ends', () => {
    expect(shiftDays('2026-06-15', 14)).toBe('2026-06-29');
    expect(shiftDays('2026-12-25', 14)).toBe('2027-01-08');
    expect(shiftDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(shiftDays('2026-06-15T00:00:00.000Z', 0)).toBe('2026-06-15');
  });
});
