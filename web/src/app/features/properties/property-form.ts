import type { Address, Property, PropertyInput, PropertyType } from '../../core/models';
import { amenitiesToText, parseAmenities } from '../../core/text';

export { amenitiesToText, parseAmenities };

export const PROPERTY_TYPES: ReadonlyArray<{ value: PropertyType; label: string }> = [
  { value: 'residential', label: 'Residential' },
  { value: 'commercial', label: 'Commercial' },
  { value: 'mixed', label: 'Mixed use' },
];

export const typeLabel = (type: PropertyType): string => PROPERTY_TYPES.find((t) => t.value === type)?.label ?? type;

// Everything the form holds, as plain text and flags.
export interface PropertyFormValue {
  name: string;
  type: PropertyType;
  line1: string;
  line2: string;
  city: string;
  state: string;
  country: string;
  postalCode: string;
  description: string;
  amenities: string; // comma separated
  manager: string; // user id, or '' for none
  isActive: boolean;
}

export function formFromProperty(p: Property | null): PropertyFormValue {
  if (!p) {
    return {
      name: '',
      type: 'residential',
      line1: '',
      line2: '',
      city: '',
      state: '',
      country: '',
      postalCode: '',
      description: '',
      amenities: '',
      manager: '',
      isActive: true,
    };
  }
  return {
    name: p.name,
    type: p.type,
    line1: p.address.line1,
    line2: p.address.line2 ?? '',
    city: p.address.city,
    state: p.address.state ?? '',
    country: p.address.country,
    postalCode: p.address.postalCode ?? '',
    description: p.description ?? '',
    amenities: amenitiesToText(p.amenities),
    manager: p.manager?.id ?? '',
    isActive: p.isActive,
  };
}

// Creating leaves empty optional fields out. Editing sends them all, so a field can be cleared
// (the address is replaced as a whole, so its empty parts simply disappear).
export function payloadFromForm(v: PropertyFormValue, mode: 'create' | 'update'): PropertyInput {
  const address: Address = { line1: v.line1.trim(), city: v.city.trim(), country: v.country.trim() };
  if (v.line2.trim()) address.line2 = v.line2.trim();
  if (v.state.trim()) address.state = v.state.trim();
  if (v.postalCode.trim()) address.postalCode = v.postalCode.trim();

  const payload: PropertyInput = {
    name: v.name.trim(),
    type: v.type,
    address,
    amenities: parseAmenities(v.amenities),
  };

  if (mode === 'create') {
    if (v.description.trim()) payload.description = v.description.trim();
    if (v.manager) payload.manager = v.manager;
  } else {
    payload.description = v.description.trim();
    payload.manager = v.manager || null;
    payload.isActive = v.isActive;
  }
  return payload;
}

export const addressSummary = (a: Address): string => [a.line1, a.city, a.country].filter(Boolean).join(', ');
