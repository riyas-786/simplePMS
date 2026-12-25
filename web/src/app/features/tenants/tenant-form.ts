import type { IdType, PortalUserInput, Tenant, TenantInput } from '../../core/models';
import { formatDate } from '../../core/format';

export const ID_TYPES: ReadonlyArray<{ value: IdType; label: string }> = [
  { value: 'national_id', label: 'National ID' },
  { value: 'passport', label: 'Passport' },
  { value: 'other', label: 'Other ID' },
];

export const idTypeLabel = (type: IdType | undefined): string => ID_TYPES.find((t) => t.value === type)?.label ?? '';

// Everything the form holds, as plain text and flags.
export interface TenantFormValue {
  name: string;
  phone: string;
  email: string;
  idType: IdType | ''; // '' = not set
  idNumber: string;
  nationality: string;
  dateOfBirth: string; // YYYY-MM-DD or ''
  ecName: string;
  ecPhone: string;
  ecRelation: string;
  notes: string;
  isActive: boolean;
}

export function formFromTenant(t: Tenant | null): TenantFormValue {
  if (!t) {
    return {
      name: '',
      phone: '',
      email: '',
      idType: '',
      idNumber: '',
      nationality: '',
      dateOfBirth: '',
      ecName: '',
      ecPhone: '',
      ecRelation: '',
      notes: '',
      isActive: true,
    };
  }
  return {
    name: t.name,
    phone: t.phone,
    email: t.email ?? '',
    idType: t.idType ?? '',
    idNumber: t.idNumber ?? '',
    nationality: t.nationality ?? '',
    dateOfBirth: t.dateOfBirth ? t.dateOfBirth.slice(0, 10) : '',
    ecName: t.emergencyContact?.name ?? '',
    ecPhone: t.emergencyContact?.phone ?? '',
    ecRelation: t.emergencyContact?.relation ?? '',
    notes: t.notes ?? '',
    isActive: t.isActive,
  };
}

// Creating leaves empty optional details out. Editing sends all of them, so a detail can be cleared:
// "" for text, null for the email, ID type and birth date (the API removes those).
export function payloadFromForm(v: TenantFormValue, mode: 'create' | 'update'): TenantInput {
  const text = (s: string) => s.trim();
  const payload: TenantInput = { name: text(v.name), phone: text(v.phone) };

  if (mode === 'create') {
    if (text(v.email)) payload.email = text(v.email).toLowerCase();
    if (v.idType) payload.idType = v.idType;
    if (text(v.idNumber)) payload.idNumber = text(v.idNumber);
    if (text(v.nationality)) payload.nationality = text(v.nationality);
    if (v.dateOfBirth) payload.dateOfBirth = v.dateOfBirth;
    const contact: NonNullable<TenantInput['emergencyContact']> = {};
    if (text(v.ecName)) contact.name = text(v.ecName);
    if (text(v.ecPhone)) contact.phone = text(v.ecPhone);
    if (text(v.ecRelation)) contact.relation = text(v.ecRelation);
    if (Object.keys(contact).length) payload.emergencyContact = contact;
    if (text(v.notes)) payload.notes = text(v.notes);
  } else {
    payload.email = text(v.email) ? text(v.email).toLowerCase() : null;
    payload.idType = v.idType || null;
    payload.idNumber = text(v.idNumber);
    payload.nationality = text(v.nationality);
    payload.dateOfBirth = v.dateOfBirth || null;
    payload.emergencyContact = { name: text(v.ecName), phone: text(v.ecPhone), relation: text(v.ecRelation) };
    payload.notes = text(v.notes);
    payload.isActive = v.isActive;
  }
  return payload;
}

// The login created for a tenant's portal access.
export function portalUserPayload(tenant: Pick<Tenant, 'name' | 'phone'>, v: { email: string; password: string }): PortalUserInput {
  const payload: PortalUserInput = {
    name: tenant.name,
    email: v.email.trim().toLowerCase(),
    role: 'tenant',
    password: v.password,
  };
  if (tenant.phone) payload.phone = tenant.phone;
  return payload;
}

// True when a YYYY-MM-DD date lies after today (UTC).
export function isFutureDate(iso: string, now: Date = new Date()): boolean {
  return iso > now.toISOString().slice(0, 10);
}

export const contactLine = (t: Pick<Tenant, 'email' | 'phone'>): string => [t.email, t.phone].filter(Boolean).join(' · ');

// "Passport · X1234", or "" when there is no ID on file
export function idSummary(t: Pick<Tenant, 'idType' | 'idNumber'>): string {
  return [idTypeLabel(t.idType), t.idNumber].filter(Boolean).join(' · ');
}

// "12B, Palm Court" for the tenant's current lease, or "" when there is none
export function leasePlace(t: Pick<Tenant, 'activeLease'>): string {
  const lease = t.activeLease;
  if (!lease) return '';
  return [lease.unit.unitNumber, lease.unit.property?.name].filter(Boolean).join(', ');
}

export const leaseUntil = (t: Pick<Tenant, 'activeLease'>): string =>
  t.activeLease ? `until ${formatDate(t.activeLease.endDate)}` : '';

// The server says "A tenant with this email already exists" / "A user with this email already exists".
export const isDuplicateEmail = (message: string): boolean => /email already exists/i.test(message);
