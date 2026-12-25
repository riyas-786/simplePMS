import type { Lease, LeaseInput, LeaseStatus, PaymentFrequency, RenewInput, TerminateInput, UnitStatus } from '../../core/models';
import { daysUntil } from '../../core/dates';
import { type RentPeriod, rentPeriodOf } from '../../core/rent';
import { formatDate } from '../../core/format';

export { daysUntil };

export const LEASE_STATUSES: ReadonlyArray<{ value: LeaseStatus; label: string }> = [
  { value: 'draft', label: 'Draft' },
  { value: 'active', label: 'Active' },
  { value: 'expired', label: 'Expired' },
  { value: 'terminated', label: 'Terminated' },
];
export const statusLabel = (status: LeaseStatus): string => LEASE_STATUSES.find((s) => s.value === status)?.label ?? status;

export const FREQUENCIES: ReadonlyArray<{ value: PaymentFrequency; label: string }> = [
  { value: 'monthly', label: 'Every month' },
  { value: 'quarterly', label: 'Every 3 months' },
  { value: 'semiannual', label: 'Every 6 months' },
  { value: 'annual', label: 'Every year' },
];
export const frequencyLabel = (f: PaymentFrequency): string => FREQUENCIES.find((x) => x.value === f)?.label ?? f;

// Everything the lease form holds. Dates are plain YYYY-MM-DD text.
export interface LeaseFormValue {
  unit: string;
  tenant: string;
  startDate: string;
  endDate: string;
  rentAmount: number | null;
  rentPeriod: RentPeriod;
  depositAmount: number | null;
  paymentFrequency: PaymentFrequency;
  dueDay: number;
  notes: string;
}

// Mirrors the server: once a lease is live, rent and dates change only by renewing it.
export const EDITABLE_FIELDS: Record<LeaseStatus, ReadonlyArray<keyof LeaseFormValue>> = {
  draft: ['tenant', 'startDate', 'endDate', 'rentAmount', 'rentPeriod', 'depositAmount', 'paymentFrequency', 'dueDay', 'notes'],
  active: ['dueDay', 'notes'],
  expired: ['notes'],
  terminated: ['notes'],
};
export const canEditField = (status: LeaseStatus, field: keyof LeaseFormValue): boolean => EDITABLE_FIELDS[status].includes(field);

const roundMoney = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;
const day = (iso: string): string => iso.slice(0, 10);

export function formFromLease(lease: Lease | null, defaults: { unit?: string; tenant?: string } = {}): LeaseFormValue {
  if (!lease) {
    return {
      unit: defaults.unit ?? '',
      tenant: defaults.tenant ?? '',
      startDate: '',
      endDate: '',
      rentAmount: null,
      rentPeriod: 'monthly',
      depositAmount: null,
      paymentFrequency: 'monthly',
      dueDay: 1,
      notes: '',
    };
  }
  return {
    unit: lease.unit.id,
    tenant: lease.tenant.id,
    startDate: day(lease.startDate),
    endDate: day(lease.endDate),
    rentAmount: lease.rentAmount,
    rentPeriod: rentPeriodOf(lease),
    depositAmount: lease.depositAmount,
    paymentFrequency: lease.paymentFrequency,
    dueDay: lease.dueDay,
    notes: lease.notes ?? '',
  };
}

// Creating: rent and deposit left blank fall back to the unit's own values on the server.
// Editing: only the fields the lease's status allows are sent.
export function payloadFromForm(v: LeaseFormValue, mode: 'create' | 'edit', status: LeaseStatus = 'draft'): LeaseInput {
  if (mode === 'create') {
    const payload: LeaseInput = {
      unit: v.unit,
      tenant: v.tenant,
      startDate: v.startDate,
      endDate: v.endDate,
      paymentFrequency: v.paymentFrequency,
      dueDay: v.dueDay,
    };
    // The period only goes with a rent that was typed in; with no rent the lease takes the unit's rent and period.
    if (v.rentAmount !== null) {
      payload.rentAmount = roundMoney(v.rentAmount);
      payload.rentPeriod = v.rentPeriod;
    }
    if (v.depositAmount !== null) payload.depositAmount = roundMoney(v.depositAmount);
    if (v.notes.trim()) payload.notes = v.notes.trim();
    return payload;
  }

  const payload: LeaseInput = {};
  for (const field of EDITABLE_FIELDS[status]) {
    switch (field) {
      case 'tenant':
        payload.tenant = v.tenant;
        break;
      case 'startDate':
        payload.startDate = v.startDate;
        break;
      case 'endDate':
        payload.endDate = v.endDate;
        break;
      case 'rentAmount':
        if (v.rentAmount !== null) payload.rentAmount = roundMoney(v.rentAmount);
        break;
      case 'rentPeriod':
        payload.rentPeriod = v.rentPeriod;
        break;
      case 'depositAmount':
        if (v.depositAmount !== null) payload.depositAmount = roundMoney(v.depositAmount);
        break;
      case 'paymentFrequency':
        payload.paymentFrequency = v.paymentFrequency;
        break;
      case 'dueDay':
        payload.dueDay = v.dueDay;
        break;
      case 'notes':
        payload.notes = v.notes.trim();
        break;
      default:
        break;
    }
  }
  return payload;
}

// ---- dates (all YYYY-MM-DD text, which also sorts correctly as text) ----
const ISO = /^\d{4}-\d{2}-\d{2}$/;

const shift = (iso: string, change: (d: Date) => void): string => {
  if (!ISO.test(iso)) return '';
  const d = new Date(`${iso}T00:00:00.000Z`);
  if (Number.isNaN(d.getTime())) return '';
  change(d);
  return d.toISOString().slice(0, 10);
};

// A 12-month lease starting on the given day ends one year later, minus a day: 2026-01-01 -> 2026-12-31.
export const addYearMinusDay = (iso: string): string =>
  shift(iso, (d) => {
    d.setUTCFullYear(d.getUTCFullYear() + 1);
    d.setUTCDate(d.getUTCDate() - 1);
  });

export const dayAfter = (iso: string): string => shift(iso, (d) => d.setUTCDate(d.getUTCDate() + 1));

export const isEndAfterStart = (start: string, end: string): boolean => end > start;

export function endHint(lease: Pick<Lease, 'status' | 'endDate'>, now: Date = new Date()): string {
  if (lease.status !== 'active') return '';
  const days = daysUntil(lease.endDate, now);
  if (days < 0) return `ended ${-days} day${-days === 1 ? '' : 's'} ago`;
  if (days === 0) return 'ends today';
  return days <= 90 ? `ends in ${days} day${days === 1 ? '' : 's'}` : '';
}

export function isEndingSoon(lease: Pick<Lease, 'status' | 'endDate'>, now: Date = new Date()): boolean {
  if (lease.status !== 'active') return false;
  const days = daysUntil(lease.endDate, now);
  return days >= 0 && days <= 30;
}

export const periodLabel = (lease: Pick<Lease, 'startDate' | 'endDate'>): string =>
  `${formatDate(lease.startDate)} to ${formatDate(lease.endDate)}`;

// ---- renew and terminate ----
export function renewPayload(v: { newEndDate: string; newRentAmount: number | null }, currentRent: number): RenewInput {
  const payload: RenewInput = { newEndDate: v.newEndDate };
  if (v.newRentAmount !== null && roundMoney(v.newRentAmount) !== roundMoney(currentRent)) {
    payload.newRentAmount = roundMoney(v.newRentAmount);
  }
  return payload;
}

export function terminatePayload(v: { terminationDate: string; reason: string }): TerminateInput {
  const payload: TerminateInput = {};
  if (v.terminationDate) payload.terminationDate = v.terminationDate;
  if (v.reason.trim()) payload.reason = v.reason.trim();
  return payload;
}

// ---- the unit picker ----
export interface UnitOption {
  id: string;
  unitNumber: string;
  status: UnitStatus;
  rentAmount: number;
  rentPeriod?: RentPeriod; // missing = per month
  depositAmount: number;
  propertyId: string;
  propertyName: string;
}

// Units grouped by property (A to Z), with unit numbers in natural order (2 before 10).
export function groupUnits(options: readonly UnitOption[]): { name: string; units: UnitOption[] }[] {
  const groups = new Map<string, { name: string; units: UnitOption[] }>();
  for (const u of options) {
    const group = groups.get(u.propertyId) ?? { name: u.propertyName, units: [] };
    group.units.push(u);
    groups.set(u.propertyId, group);
  }
  return [...groups.values()]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((g) => ({
      name: g.name,
      units: [...g.units].sort((a, b) => a.unitNumber.localeCompare(b.unitNumber, undefined, { numeric: true })),
    }));
}

export function unitOptionText(u: Pick<UnitOption, 'unitNumber' | 'status'>): string {
  if (u.status === 'vacant') return u.unitNumber;
  return `${u.unitNumber} (${u.status === 'maintenance' ? 'under maintenance' : u.status})`;
}

// ---- links such as /leases?tenant=...&status=active&expiringInDays=30 ----
export interface LeaseListQuery {
  tenant: string;
  unit: string;
  status: string;
  expiring: string;
}

// Anything that is not a valid value is ignored, so a mistyped link can't send junk to the server.
export function parseListQuery(get: (key: string) => string | null): LeaseListQuery {
  const id = (v: string | null): string => (v && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v) ? v : '');
  const status = get('status');
  const expiring = get('expiringInDays');
  return {
    tenant: id(get('tenant')),
    unit: id(get('unit')),
    status: LEASE_STATUSES.some((s) => s.value === status) ? (status as string) : '',
    expiring: expiring && ['30', '60', '90'].includes(expiring) ? expiring : '',
  };
}
