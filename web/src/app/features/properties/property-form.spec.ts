import { PROPERTY_TYPES, addressSummary, amenitiesToText, formFromProperty, parseAmenities, payloadFromForm, typeLabel } from './property-form';
import type { Property } from '../../core/models';

const property: Property = {
  id: 'p1',
  name: 'Palm Court',
  type: 'mixed',
  address: { line1: '1 Marina Walk', line2: 'Tower B', city: 'Dubai', state: 'Dubai', country: 'UAE', postalCode: '12345' },
  description: 'Waterfront',
  amenities: ['Parking', 'Gym'],
  photos: [],
  manager: { id: 'u1', name: 'Sam Manager' },
  isActive: false,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

describe('amenities', () => {
  it('trims, drops empties and repeats (ignoring case), keeps the first spelling', () => {
    expect(parseAmenities(' Parking, gym ,  Pool, parking,, ')).toEqual(['Parking', 'gym', 'Pool']);
    expect(parseAmenities('')).toEqual([]);
  });

  it('turns a list back into text', () => {
    expect(amenitiesToText(['Parking', 'Gym'])).toBe('Parking, Gym');
    expect(amenitiesToText(undefined)).toBe('');
  });
});

describe('property form', () => {
  it('starts empty and active for a new property', () => {
    const v = formFromProperty(null);
    expect(v.name).toBe('');
    expect(v.type).toBe('residential');
    expect(v.isActive).toBe(true);
    expect(v.manager).toBe('');
  });

  it('fills every field from an existing property', () => {
    const v = formFromProperty(property);
    expect(v.name).toBe('Palm Court');
    expect(v.line2).toBe('Tower B');
    expect(v.amenities).toBe('Parking, Gym');
    expect(v.manager).toBe('u1');
    expect(v.isActive).toBe(false);
  });

  it('create: leaves empty optional fields out', () => {
    const payload = payloadFromForm(
      { ...formFromProperty(null), name: '  Sunrise  ', line1: ' 5 High St ', city: 'Leeds', country: 'UK', amenities: 'Lift' },
      'create',
    );
    expect(payload).toEqual({
      name: 'Sunrise',
      type: 'residential',
      address: { line1: '5 High St', city: 'Leeds', country: 'UK' },
      amenities: ['Lift'],
    });
  });

  it('create: includes the manager and description when given', () => {
    const payload = payloadFromForm({ ...formFromProperty(null), name: 'A', line1: 'x', city: 'y', country: 'z', description: ' Nice ', manager: 'u9' }, 'create');
    expect(payload.description).toBe('Nice');
    expect(payload.manager).toBe('u9');
  });

  it('update: sends everything so fields can be cleared, and null removes the manager', () => {
    const payload = payloadFromForm({ ...formFromProperty(property), description: '', manager: '', line2: '' }, 'update');
    expect(payload.description).toBe('');
    expect(payload.manager).toBeNull();
    expect(payload.isActive).toBe(false);
    expect(payload.address).toEqual({ line1: '1 Marina Walk', city: 'Dubai', state: 'Dubai', country: 'UAE', postalCode: '12345' });
  });
});

describe('labels', () => {
  it('shows a friendly type name and a short address', () => {
    expect(typeLabel('mixed')).toBe('Mixed use');
    expect(PROPERTY_TYPES.length).toBe(3);
    expect(addressSummary(property.address)).toBe('1 Marina Walk, Dubai, UAE');
  });
});
