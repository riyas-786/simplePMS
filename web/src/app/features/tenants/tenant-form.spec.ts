import {
  ID_TYPES,
  contactLine,
  formFromTenant,
  idSummary,
  idTypeLabel,
  isDuplicateEmail,
  isFutureDate,
  leasePlace,
  leaseUntil,
  payloadFromForm,
  portalUserPayload,
} from './tenant-form';
import type { Tenant } from '../../core/models';

const tenant: Tenant = {
  id: 't1',
  name: 'Amira Khan',
  email: 'amira@example.com',
  phone: '0501234567',
  idType: 'passport',
  idNumber: 'P123',
  nationality: 'Jordanian',
  dateOfBirth: '1990-05-17T00:00:00.000Z',
  emergencyContact: { name: 'Sami', phone: '0507654321', relation: 'Brother' },
  notes: 'Prefers calls',
  hasPortalLogin: true,
  isActive: true,
  activeLease: { id: 'l1', unit: { unitNumber: '12B', property: { name: 'Palm Court' } }, endDate: '2027-01-14T00:00:00.000Z', rentAmount: 1200 },
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

describe('tenant form', () => {
  it('starts empty and active for a new tenant', () => {
    const v = formFromTenant(null);
    expect(v.name).toBe('');
    expect(v.idType).toBe('');
    expect(v.dateOfBirth).toBe('');
    expect(v.isActive).toBe(true);
  });

  it('fills every field, with the birth date as a plain YYYY-MM-DD', () => {
    const v = formFromTenant(tenant);
    expect(v.email).toBe('amira@example.com');
    expect(v.idType).toBe('passport');
    expect(v.dateOfBirth).toBe('1990-05-17');
    expect(v.ecRelation).toBe('Brother');
  });

  it('create: trims, lowercases the email and leaves empty details out', () => {
    const payload = payloadFromForm({ ...formFromTenant(null), name: '  Ben Ito ', phone: ' 0555 ', email: ' BEN@Example.COM ' }, 'create');
    expect(payload).toEqual({ name: 'Ben Ito', phone: '0555', email: 'ben@example.com' });
  });

  it('create: includes the emergency contact only for the parts that were filled in', () => {
    const payload = payloadFromForm({ ...formFromTenant(null), name: 'A', phone: '123', ecName: 'Sam', ecRelation: '' }, 'create');
    expect(payload.emergencyContact).toEqual({ name: 'Sam' });
  });

  it('update: sends everything, with null to clear the email, ID type and birth date', () => {
    const payload = payloadFromForm({ ...formFromTenant(tenant), email: '', idType: '', dateOfBirth: '', notes: '' }, 'update');
    expect(payload.email).toBeNull();
    expect(payload.idType).toBeNull();
    expect(payload.dateOfBirth).toBeNull();
    expect(payload.notes).toBe('');
    expect(payload.isActive).toBe(true);
    expect(payload.emergencyContact).toEqual({ name: 'Sami', phone: '0507654321', relation: 'Brother' });
  });

  it('update: keeps the details that are still filled in', () => {
    const payload = payloadFromForm(formFromTenant(tenant), 'update');
    expect(payload.email).toBe('amira@example.com');
    expect(payload.idType).toBe('passport');
    expect(payload.dateOfBirth).toBe('1990-05-17');
  });
});

describe('portal login', () => {
  it('builds the tenant login from the tenant and the form', () => {
    expect(portalUserPayload(tenant, { email: ' Amira@Example.com ', password: 'Secret123!' })).toEqual({
      name: 'Amira Khan',
      email: 'amira@example.com',
      role: 'tenant',
      password: 'Secret123!',
      phone: '0501234567',
    });
  });
});

describe('dates and labels', () => {
  it('knows a date of birth in the future is wrong', () => {
    const now = new Date('2026-06-15T10:00:00.000Z');
    expect(isFutureDate('2026-06-16', now)).toBe(true);
    expect(isFutureDate('2026-06-15', now)).toBe(false);
    expect(isFutureDate('1990-01-01', now)).toBe(false);
  });

  it('shows contact, ID and lease summaries', () => {
    expect(contactLine(tenant)).toBe('amira@example.com · 0501234567');
    expect(contactLine({ phone: '055' })).toBe('055');
    expect(idSummary(tenant)).toBe('Passport · P123');
    expect(idSummary({})).toBe('');
    expect(leasePlace(tenant)).toBe('12B, Palm Court');
    expect(leasePlace({ activeLease: null })).toBe('');
    expect(leaseUntil(tenant)).toContain('2027');
    expect(leaseUntil({})).toBe('');
    expect(idTypeLabel('national_id')).toBe('National ID');
    expect(ID_TYPES.length).toBe(3);
  });

  it('recognises the duplicate-email errors from the server', () => {
    expect(isDuplicateEmail('A tenant with this email already exists')).toBe(true);
    expect(isDuplicateEmail('A user with this email already exists')).toBe(true);
    expect(isDuplicateEmail('Validation failed')).toBe(false);
  });
});
