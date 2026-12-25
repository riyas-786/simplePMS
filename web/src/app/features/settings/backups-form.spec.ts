import { contents, isStale, kindLabel } from './backups-form';

describe('backup wording', () => {
  it('says who made it', () => {
    expect(kindLabel('auto')).toBe('Nightly');
    expect(kindLabel('manual')).toBe('Made by hand');
  });

  it('describes what is inside', () => {
    expect(contents({ records: 1240, uploadFiles: 12 })).toBe('1,240 records and 12 files');
    expect(contents({ records: 1, uploadFiles: 1 })).toBe('1 record and 1 file');
    expect(contents({ records: 0, uploadFiles: 0 })).toBe('0 records and 0 files');
  });
});

describe('a missing recent backup', () => {
  const now = new Date('2026-11-21T10:00:00Z');
  it('is flagged when there is none', () => {
    expect(isStale([], now)).toBe(true);
  });
  it('is flagged when the newest is older than three days', () => {
    expect(isStale([{ createdAt: '2026-11-17T09:00:00Z' }], now)).toBe(true);
  });
  it('is not flagged when one is recent, whatever the order', () => {
    expect(isStale([{ createdAt: '2026-10-01T00:00:00Z' }, { createdAt: '2026-11-21T02:30:00Z' }], now)).toBe(false);
    expect(isStale([{ createdAt: '2026-11-18T11:00:00Z' }], now)).toBe(false);
  });
});
