import type { Unit, UnitInput, UnitStatus } from '../../core/models';
import { type RentPeriod, rentPeriodOf } from '../../core/rent';
import { amenitiesToText, parseAmenities } from '../../core/text';

export const UNIT_STATUSES: ReadonlyArray<{ value: UnitStatus; label: string }> = [
  { value: 'vacant', label: 'Vacant' },
  { value: 'occupied', label: 'Occupied' },
  { value: 'maintenance', label: 'Under maintenance' },
];

// A person can set these two. "Occupied" is set by activating a lease, never by hand.
export const EDITABLE_STATUSES = UNIT_STATUSES.filter((s) => s.value !== 'occupied');

export const statusLabel = (status: UnitStatus): string => UNIT_STATUSES.find((s) => s.value === status)?.label ?? status;

export interface UnitFormValue {
  property: string;
  unitNumber: string;
  floor: number | null;
  bedrooms: number;
  bathrooms: number;
  areaSqft: number | null;
  rentAmount: number | null;
  rentPeriod: RentPeriod;
  depositAmount: number;
  status: UnitStatus;
  amenities: string; // comma separated
  notes: string;
}

const roundMoney = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

export function formFromUnit(unit: Unit | null, defaultProperty = ''): UnitFormValue {
  if (!unit) {
    return {
      property: defaultProperty,
      unitNumber: '',
      floor: null,
      bedrooms: 1,
      bathrooms: 1,
      areaSqft: null,
      rentAmount: null,
      rentPeriod: 'monthly',
      depositAmount: 0,
      status: 'vacant',
      amenities: '',
      notes: '',
    };
  }
  return {
    property: unit.property.id,
    unitNumber: unit.unitNumber,
    floor: unit.floor ?? null,
    bedrooms: unit.bedrooms,
    bathrooms: unit.bathrooms,
    areaSqft: unit.areaSqft ?? null,
    rentAmount: unit.rentAmount,
    rentPeriod: rentPeriodOf(unit),
    depositAmount: unit.depositAmount,
    status: unit.status,
    amenities: amenitiesToText(unit.amenities),
    notes: unit.notes ?? '',
  };
}

// Creating leaves empty optional fields out. Editing sends notes even when empty so they can be cleared,
// never sends the property (a unit cannot move), and leaves the status alone when it is locked by a lease.
export function payloadFromForm(v: UnitFormValue, mode: 'create' | 'update', options: { lockStatus?: boolean } = {}): UnitInput {
  const payload: UnitInput = {
    unitNumber: v.unitNumber.trim(),
    bedrooms: v.bedrooms,
    bathrooms: v.bathrooms,
    rentAmount: roundMoney(v.rentAmount ?? 0),
    rentPeriod: v.rentPeriod,
    depositAmount: roundMoney(v.depositAmount),
    amenities: parseAmenities(v.amenities),
  };
  if (v.floor !== null) payload.floor = Math.trunc(v.floor);
  if (v.areaSqft !== null) payload.areaSqft = v.areaSqft;

  if (mode === 'create') {
    payload.property = v.property;
    payload.status = v.status;
    if (v.notes.trim()) payload.notes = v.notes.trim();
  } else {
    payload.notes = v.notes.trim();
    if (!options.lockStatus) payload.status = v.status;
  }
  return payload;
}

// "Studio · 1 bath", "2 bed · 1.5 bath"
export function layoutSummary(u: { bedrooms: number; bathrooms: number }): string {
  const beds = u.bedrooms === 0 ? 'Studio' : `${u.bedrooms} bed`;
  return `${beds} · ${u.bathrooms} bath`;
}

// "Floor 3 · 850 sq ft" (either part may be missing)
export function layoutDetails(u: { floor?: number | null; areaSqft?: number | null }): string {
  const parts: string[] = [];
  if (u.floor !== undefined && u.floor !== null) parts.push(u.floor === 0 ? 'Ground floor' : `Floor ${u.floor}`);
  if (u.areaSqft !== undefined && u.areaSqft !== null) parts.push(`${u.areaSqft} sq ft`);
  return parts.join(' · ');
}

// The server says "Duplicate value for: property, unitNumber" when the number is already used in that property.
export const isDuplicateUnit = (message: string): boolean => /unitNumber/i.test(message);
