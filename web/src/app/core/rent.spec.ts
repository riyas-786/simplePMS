import { RENT_PERIODS, perText, rentPeriodOf } from './rent';

describe('rent periods', () => {
  it('offers day, month and year', () => {
    expect(RENT_PERIODS.map((p) => p.value)).toEqual(['daily', 'monthly', 'yearly']);
  });

  it('records without a period are monthly rents', () => {
    expect(rentPeriodOf({})).toBe('monthly');
    expect(rentPeriodOf(null)).toBe('monthly');
    expect(rentPeriodOf({ rentPeriod: 'yearly' })).toBe('yearly');
  });

  it('says what the rent is per, in words', () => {
    expect(perText('daily')).toBe('per day');
    expect(perText('monthly')).toBe('per month');
    expect(perText('yearly')).toBe('per year');
    expect(perText(undefined)).toBe('per month');
  });
});
