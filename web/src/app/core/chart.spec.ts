import { buildBars, percentChange, share } from './chart';
import { plural } from './format';

describe('income chart', () => {
  it('scales both series against the largest value', () => {
    const bars = buildBars([
      { month: '2025-12', collected: 500, billed: 1000 },
      { month: '2026-01', collected: 1000, billed: 800 },
    ]);
    expect(bars.map((b) => b.label)).toEqual(['Dec', 'Jan']);
    expect(bars[0].billedPct).toBe(100);
    expect(bars[0].collectedPct).toBe(50);
    expect(bars[1].collectedPct).toBe(100);
    expect(bars[1].billedPct).toBe(80);
  });

  it('keeps tiny non-zero values visible and zeros empty', () => {
    const bars = buildBars([
      { month: '2026-01', collected: 1, billed: 100000 },
      { month: '2026-02', collected: 0, billed: 0 },
    ]);
    expect(bars[0].collectedPct).toBe(2);
    expect(bars[1].collectedPct).toBe(0);
    expect(bars[1].billedPct).toBe(0);
  });

  it('handles an empty series and keeps extra fields', () => {
    expect(buildBars([])).toEqual([]);
    const [bar] = buildBars([{ month: '2026-03', collected: 5, billed: 5, payments: 2 }]);
    expect(bar.payments).toBe(2);
  });
});

describe('helpers', () => {
  it('percentChange compares against the previous period', () => {
    expect(percentChange(150, 100)).toBe(50);
    expect(percentChange(50, 100)).toBe(-50);
    expect(percentChange(100, 0)).toBeNull();
  });

  it('share is a rounded percentage and safe with a zero total', () => {
    expect(share(1, 3)).toBe(33.3);
    expect(share(5, 0)).toBe(0);
  });

  it('plural picks the right form', () => {
    expect(plural(1, 'invoice')).toBe('1 invoice');
    expect(plural(3, 'invoice')).toBe('3 invoices');
    expect(plural(0, 'lease')).toBe('0 leases');
  });
});
