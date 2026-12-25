import {
  EDITABLE_FIELDS,
  FREQUENCIES,
  addYearMinusDay,
  canEditField,
  dayAfter,
  daysUntil,
  endHint,
  formFromLease,
  frequencyLabel,
  groupUnits,
  isEndAfterStart,
  isEndingSoon,
  parseListQuery,
  payloadFromForm,
  periodLabel,
  renewPayload,
  statusLabel,
  terminatePayload,
  unitOptionText,
} from './lease-form';
import type { Lease } from '../../core/models';

const lease: Lease = {
  id: 'l1',
  unit: { id: 'u1', unitNumber: '12B', property: { id: 'p1', name: 'Palm Court' } },
  tenant: { id: 't1', name: 'Amira Khan', phone: '0501234567' },
  startDate: '2026-01-01T00:00:00.000Z',
  endDate: '2026-12-31T00:00:00.000Z',
  rentAmount: 1200.5,
  depositAmount: 1200.5,
  paymentFrequency: 'quarterly',
  dueDay: 5,
  status: 'active',
  renewals: [],
  notes: 'Corner unit',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};
const blank = formFromLease(null, { unit: 'u9', tenant: 't9' });

describe('lease form', () => {
  it('starts blank, monthly, due on the 1st, with any chosen unit and tenant filled in', () => {
    expect(blank.unit).toBe('u9');
    expect(blank.tenant).toBe('t9');
    expect(blank.paymentFrequency).toBe('monthly');
    expect(blank.dueDay).toBe(1);
    expect(blank.rentAmount).toBeNull();
  });

  it('fills every field from an existing lease, with plain YYYY-MM-DD dates', () => {
    const v = formFromLease(lease);
    expect(v.startDate).toBe('2026-01-01');
    expect(v.endDate).toBe('2026-12-31');
    expect(v.unit).toBe('u1');
    expect(v.paymentFrequency).toBe('quarterly');
    expect(v.dueDay).toBe(5);
  });

  it('create: leaves rent and deposit out when blank so the unit values apply, rounds them when given', () => {
    const base = { ...blank, unit: 'u1', tenant: 't1', startDate: '2026-02-01', endDate: '2027-01-31' };
    expect(payloadFromForm(base, 'create')).toEqual({
      unit: 'u1',
      tenant: 't1',
      startDate: '2026-02-01',
      endDate: '2027-01-31',
      paymentFrequency: 'monthly',
      dueDay: 1,
    });
    const custom = payloadFromForm({ ...base, rentAmount: 999.999, depositAmount: 0, notes: ' hi ' }, 'create');
    expect(custom.rentAmount).toBe(1000);
    expect(custom.rentPeriod).toBe('monthly');
    expect(custom.depositAmount).toBe(0);
    expect(custom.notes).toBe('hi');
  });

  it('create: the rent period goes with a typed rent, never alone', () => {
    const base = { ...blank, unit: 'u1', tenant: 't1', startDate: '2026-02-01', endDate: '2027-01-31' };
    const yearly = payloadFromForm({ ...base, rentAmount: 24000, rentPeriod: 'yearly' }, 'create');
    expect(yearly.rentAmount).toBe(24000);
    expect(yearly.rentPeriod).toBe('yearly');
    // no rent typed: the server uses the unit's rent and the unit's period
    expect('rentPeriod' in payloadFromForm({ ...base, rentPeriod: 'daily' }, 'create')).toBe(false);
  });

  it('edit: a draft can change what the rent is per; a lease that is live cannot', () => {
    const draft = payloadFromForm({ ...formFromLease({ ...lease, status: 'draft' }), rentPeriod: 'daily' }, 'edit', 'draft');
    expect(draft.rentPeriod).toBe('daily');
    expect('rentPeriod' in payloadFromForm(formFromLease(lease), 'edit', 'active')).toBe(false);
    expect(canEditField('draft', 'rentPeriod')).toBe(true);
    expect(canEditField('active', 'rentPeriod')).toBe(false);
    expect(formFromLease(lease).rentPeriod).toBe('monthly');
    expect(formFromLease({ ...lease, rentPeriod: 'yearly' }).rentPeriod).toBe('yearly');
  });

  it('edit: a draft sends every editable field but never the unit', () => {
    const payload = payloadFromForm(formFromLease({ ...lease, status: 'draft' }), 'edit', 'draft');
    expect('unit' in payload).toBe(false);
    expect(payload.tenant).toBe('t1');
    expect(payload.startDate).toBe('2026-01-01');
    expect(payload.rentAmount).toBe(1200.5);
  });

  it('edit: an active lease sends only the due day and notes; ended leases only notes', () => {
    expect(payloadFromForm(formFromLease(lease), 'edit', 'active')).toEqual({ dueDay: 5, notes: 'Corner unit' });
    expect(payloadFromForm(formFromLease(lease), 'edit', 'expired')).toEqual({ notes: 'Corner unit' });
    expect(payloadFromForm({ ...formFromLease(lease), notes: '' }, 'edit', 'terminated')).toEqual({ notes: '' });
  });

  it('knows which fields each status allows (same rules as the server)', () => {
    expect(canEditField('draft', 'startDate')).toBe(true);
    expect(canEditField('active', 'startDate')).toBe(false);
    expect(canEditField('active', 'dueDay')).toBe(true);
    expect(canEditField('expired', 'dueDay')).toBe(false);
    expect(canEditField('draft', 'unit')).toBe(false);
    expect(EDITABLE_FIELDS.terminated.length).toBe(1);
  });
});

describe('dates', () => {
  it('a 12-month lease ends a year later minus a day, even across a leap day', () => {
    expect(addYearMinusDay('2026-01-01')).toBe('2026-12-31');
    expect(addYearMinusDay('2026-03-15')).toBe('2027-03-14');
    expect(addYearMinusDay('2024-02-29')).toBe('2025-02-28');
    expect(addYearMinusDay('nonsense')).toBe('');
    expect(addYearMinusDay('')).toBe('');
  });

  it('finds the next day and compares dates as text', () => {
    expect(dayAfter('2026-12-31')).toBe('2027-01-01');
    expect(dayAfter('2026-02-28')).toBe('2026-03-01');
    expect(isEndAfterStart('2026-01-01', '2026-01-02')).toBe(true);
    expect(isEndAfterStart('2026-01-01', '2026-01-01')).toBe(false);
  });

  it('counts whole days from today, and words them for the list', () => {
    const now = new Date('2026-06-15T18:30:00.000Z');
    expect(daysUntil('2026-06-15T00:00:00.000Z', now)).toBe(0);
    expect(daysUntil('2026-06-25T00:00:00.000Z', now)).toBe(10);
    expect(daysUntil('2026-06-12T00:00:00.000Z', now)).toBe(-3);
    const active = (end: string) => ({ status: 'active' as const, endDate: end });
    expect(endHint(active('2026-06-25T00:00:00.000Z'), now)).toBe('ends in 10 days');
    expect(endHint(active('2026-06-16T00:00:00.000Z'), now)).toBe('ends in 1 day');
    expect(endHint(active('2026-06-15T00:00:00.000Z'), now)).toBe('ends today');
    expect(endHint(active('2026-06-12T00:00:00.000Z'), now)).toBe('ended 3 days ago');
    expect(endHint(active('2027-06-15T00:00:00.000Z'), now)).toBe('');
    expect(endHint({ status: 'draft', endDate: '2026-06-25T00:00:00.000Z' }, now)).toBe('');
  });

  it('flags only active leases ending within 30 days', () => {
    const now = new Date('2026-06-15T00:00:00.000Z');
    expect(isEndingSoon({ status: 'active', endDate: '2026-07-10T00:00:00.000Z' }, now)).toBe(true);
    expect(isEndingSoon({ status: 'active', endDate: '2026-09-10T00:00:00.000Z' }, now)).toBe(false);
    expect(isEndingSoon({ status: 'expired', endDate: '2026-07-10T00:00:00.000Z' }, now)).toBe(false);
  });

  it('shows the period as two calendar days', () => {
    const text = periodLabel(lease);
    expect(text).toContain('2026');
    expect(text.includes(' to ')).toBe(true);
  });
});

describe('renew and terminate', () => {
  it('renew: sends a new rent only when it changed', () => {
    expect(renewPayload({ newEndDate: '2027-12-31', newRentAmount: 1200.5 }, 1200.5)).toEqual({ newEndDate: '2027-12-31' });
    expect(renewPayload({ newEndDate: '2027-12-31', newRentAmount: null }, 1200.5)).toEqual({ newEndDate: '2027-12-31' });
    expect(renewPayload({ newEndDate: '2027-12-31', newRentAmount: 1300 }, 1200.5)).toEqual({ newEndDate: '2027-12-31', newRentAmount: 1300 });
  });

  it('terminate: leaves out an empty reason', () => {
    expect(terminatePayload({ terminationDate: '2026-08-01', reason: '  ' })).toEqual({ terminationDate: '2026-08-01' });
    expect(terminatePayload({ terminationDate: '', reason: ' Moved abroad ' })).toEqual({ reason: 'Moved abroad' });
  });
});

describe('unit picker', () => {
  const u = (id: string, unitNumber: string, propertyId: string, propertyName: string, status: 'vacant' | 'occupied' | 'maintenance' = 'vacant') => ({
    id,
    unitNumber,
    status,
    rentAmount: 1,
    depositAmount: 0,
    propertyId,
    propertyName,
  });

  it('groups by property (A to Z) with unit numbers in natural order', () => {
    const groups = groupUnits([u('1', '10', 'b', 'Zeta Tower'), u('2', '2', 'b', 'Zeta Tower'), u('3', '1', 'a', 'Alpha Court')]);
    expect(groups.map((g) => g.name)).toEqual(['Alpha Court', 'Zeta Tower']);
    expect(groups[1].units.map((x) => x.unitNumber)).toEqual(['2', '10']);
  });

  it('marks units that are not vacant', () => {
    expect(unitOptionText({ unitNumber: '5', status: 'vacant' })).toBe('5');
    expect(unitOptionText({ unitNumber: '5', status: 'occupied' })).toBe('5 (occupied)');
    expect(unitOptionText({ unitNumber: '5', status: 'maintenance' })).toBe('5 (under maintenance)');
  });
});

describe('labels and links', () => {
  it('has friendly names', () => {
    expect(statusLabel('terminated')).toBe('Terminated');
    expect(frequencyLabel('quarterly')).toBe('Every 3 months');
    expect(FREQUENCIES.length).toBe(4);
  });

  it('reads filters from a link and ignores anything invalid', () => {
    const query = (o: Record<string, string>) => parseListQuery((k) => o[k] ?? null);
    const id = '1a1a1a1a-1a1a-4a1a-8a1a-1a1a1a1a1a1a'; // ids are UUIDs
    expect(query({ tenant: id, status: 'active', expiringInDays: '60' })).toEqual({ tenant: id, unit: '', status: 'active', expiring: '60' });
    expect(query({ tenant: 'not-an-id', unit: '123', status: 'bogus', expiringInDays: '45' })).toEqual({ tenant: '', unit: '', status: '', expiring: '' });
    expect(query({})).toEqual({ tenant: '', unit: '', status: '', expiring: '' });
  });
});
