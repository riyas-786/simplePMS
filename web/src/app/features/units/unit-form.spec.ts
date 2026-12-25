import { EDITABLE_STATUSES, UNIT_STATUSES, formFromUnit, isDuplicateUnit, layoutDetails, layoutSummary, payloadFromForm, statusLabel } from './unit-form';
import type { Unit } from '../../core/models';

const unit: Unit = {
  id: 'u1',
  property: { id: 'p1', name: 'Palm Court', address: { city: 'Dubai' } },
  unitNumber: '12B',
  floor: 3,
  bedrooms: 2,
  bathrooms: 1.5,
  areaSqft: 850,
  rentAmount: 1200.5,
  depositAmount: 1200.5,
  status: 'occupied',
  amenities: ['Balcony', 'Parking'],
  notes: 'Corner unit',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

describe('unit form', () => {
  it('starts blank for a new unit, with the chosen property filled in', () => {
    const v = formFromUnit(null, 'p9');
    expect(v.property).toBe('p9');
    expect(v.status).toBe('vacant');
    expect(v.rentAmount).toBeNull();
    expect(v.bedrooms).toBe(1);
  });

  it('fills every field from an existing unit', () => {
    const v = formFromUnit(unit);
    expect(v.property).toBe('p1');
    expect(v.unitNumber).toBe('12B');
    expect(v.floor).toBe(3);
    expect(v.amenities).toBe('Balcony, Parking');
    expect(v.status).toBe('occupied');
  });

  it('create: trims, rounds money to cents, leaves empty optional fields out', () => {
    const payload = payloadFromForm(
      { ...formFromUnit(null, 'p1'), unitNumber: '  7  ', rentAmount: 1200.456, depositAmount: 0, amenities: 'Lift, lift' },
      'create',
    );
    expect(payload).toEqual({
      property: 'p1',
      unitNumber: '7',
      bedrooms: 1,
      bathrooms: 1,
      rentAmount: 1200.46,
      rentPeriod: 'monthly',
      depositAmount: 0,
      amenities: ['Lift'],
      status: 'vacant',
    });
  });

  it('the rent can be per day, per month or per year; older records without a period are monthly', () => {
    expect(formFromUnit(null, 'p1').rentPeriod).toBe('monthly');
    expect(formFromUnit(unit).rentPeriod).toBe('monthly');
    expect(formFromUnit({ ...unit, rentPeriod: 'yearly' }).rentPeriod).toBe('yearly');
    const daily = payloadFromForm({ ...formFromUnit({ ...unit, rentPeriod: 'daily' }), rentAmount: 250 }, 'update');
    expect(daily.rentPeriod).toBe('daily');
    expect(daily.rentAmount).toBe(250);
    expect(payloadFromForm({ ...formFromUnit(null, 'p1'), rentPeriod: 'yearly', rentAmount: 24000 }, 'create').rentPeriod).toBe('yearly');
  });

  it('create: includes floor, area and notes when given; floor is whole-numbered', () => {
    const payload = payloadFromForm(
      { ...formFromUnit(null, 'p1'), unitNumber: '1', rentAmount: 500, floor: -1, areaSqft: 400, notes: ' Basement ' },
      'create',
    );
    expect(payload.floor).toBe(-1);
    expect(payload.areaSqft).toBe(400);
    expect(payload.notes).toBe('Basement');
  });

  it('update: never sends the property, and sends notes even when emptied', () => {
    const payload = payloadFromForm({ ...formFromUnit(unit), status: 'vacant', notes: '' }, 'update');
    expect('property' in payload).toBe(false);
    expect(payload.notes).toBe('');
    expect(payload.status).toBe('vacant');
  });

  it('update: leaves the status out when a lease owns it', () => {
    const payload = payloadFromForm(formFromUnit(unit), 'update', { lockStatus: true });
    expect('status' in payload).toBe(false);
  });
});

describe('unit labels', () => {
  it('summarises the layout', () => {
    expect(layoutSummary({ bedrooms: 0, bathrooms: 1 })).toBe('Studio · 1 bath');
    expect(layoutSummary({ bedrooms: 2, bathrooms: 1.5 })).toBe('2 bed · 1.5 bath');
    expect(layoutDetails({ floor: 3, areaSqft: 850 })).toBe('Floor 3 · 850 sq ft');
    expect(layoutDetails({ floor: 0 })).toBe('Ground floor');
    expect(layoutDetails({})).toBe('');
  });

  it('offers occupied only as a label, never as something to pick', () => {
    expect(UNIT_STATUSES.length).toBe(3);
    expect(EDITABLE_STATUSES.map((s) => s.value)).toEqual(['vacant', 'maintenance']);
    expect(statusLabel('maintenance')).toBe('Under maintenance');
  });

  it('recognises the duplicate-unit-number error from the server', () => {
    expect(isDuplicateUnit('Duplicate value for: property, unitNumber')).toBe(true);
    expect(isDuplicateUnit('Validation failed')).toBe(false);
  });
});
