import type { Role, User, UserCreateInput, UserUpdateInput } from '../../core/models';

// Staff roles an admin can give. Tenant logins are made from the Tenants screen, because they have to be
// linked to a tenant record.
export const STAFF_ROLE_OPTIONS: ReadonlyArray<{ value: Role; label: string; help: string }> = [
  { value: 'admin', label: 'Administrator', help: 'Can do everything, including managing users and settings.' },
  { value: 'manager', label: 'Manager', help: 'Runs properties, tenants, leases, invoices, payments and maintenance.' },
  { value: 'accountant', label: 'Accountant', help: 'Sees everything about money; can invoice and record payments. Cannot change leases or properties.' },
  { value: 'maintenance', label: 'Maintenance', help: 'Sees only the repair work assigned to them.' },
];

export const roleLabel = (role: Role): string =>
  role === 'tenant' ? 'Tenant' : (STAFF_ROLE_OPTIONS.find((r) => r.value === role)?.label ?? role);

export const roleHelp = (role: Role): string => STAFF_ROLE_OPTIONS.find((r) => r.value === role)?.help ?? '';

export const ROLE_FILTERS: ReadonlyArray<{ value: Role; label: string }> = [
  ...STAFF_ROLE_OPTIONS.map((r) => ({ value: r.value, label: r.label })),
  { value: 'tenant', label: 'Tenant' },
];

// The "Show" choices. The values are what the API takes for isActive ('' = everyone).
export const STATUS_FILTERS: ReadonlyArray<{ value: string; label: string }> = [
  { value: 'true', label: 'Active logins' },
  { value: 'false', label: 'Switched off' },
  { value: '', label: 'Everyone' },
];

export const EMAIL_PATTERN = /^\S+@\S+\.\S+$/;
export const MIN_PASSWORD = 8;

// ---- what each person may do (the server enforces the same rules) ----
export const isSelf = (user: Pick<User, 'id'>, me: Pick<User, 'id'> | null | undefined): boolean =>
  !!me && user.id === me.id;

// Nobody can switch themselves off or change their own role (that would lock the last admin out).
export const canSwitchOff = (user: User, me: Pick<User, 'id'> | null | undefined): boolean =>
  user.isActive && !isSelf(user, me);
export const canSwitchOn = (user: User): boolean => !user.isActive;
// A tenant's role is tied to their tenant record, so it stays as it is.
export const canChangeRole = (user: User, me: Pick<User, 'id'> | null | undefined): boolean =>
  !isSelf(user, me) && user.role !== 'tenant';

// ---- the form ----
export interface UserFormValue {
  name: string;
  email: string;
  phone: string;
  role: Role;
  password: string;
}

export function createPayload(v: UserFormValue): UserCreateInput {
  const out: UserCreateInput = {
    name: v.name.trim(),
    email: v.email.trim().toLowerCase(),
    role: v.role,
    password: v.password,
  };
  if (v.phone.trim()) out.phone = v.phone.trim();
  return out;
}

// Only what changed is sent. The email is the login and cannot be changed.
export function updatePayload(before: User, v: Pick<UserFormValue, 'name' | 'phone' | 'role'>): UserUpdateInput {
  const out: UserUpdateInput = {};
  if (v.name.trim() !== before.name) out.name = v.name.trim();
  if (v.phone.trim() !== (before.phone ?? '')) out.phone = v.phone.trim();
  if (v.role !== before.role) out.role = v.role;
  return out;
}

// ---- passwords ----
// Letters and digits that cannot be mistaken for each other when read aloud or typed from a note.
const LOWER = 'abcdefghijkmnpqrstuvwxyz';
const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const DIGITS = '23456789';

// A number from 0 to max - 1 from the browser's secure random source.
export function secureInt(max: number): number {
  const buffer = new Uint32Array(1);
  const limit = Math.floor(0x100000000 / max) * max; // throw away values that would favour small numbers
  do {
    crypto.getRandomValues(buffer);
  } while (buffer[0] >= limit);
  return buffer[0] % max;
}

// A random password with at least one lower-case letter, one capital and one digit.
export function generatePassword(random: (max: number) => number = secureInt, length = 12): string {
  const all = LOWER + UPPER + DIGITS;
  const pick = (set: string): string => set[random(set.length)];
  const chars = [pick(LOWER), pick(UPPER), pick(DIGITS)];
  while (chars.length < Math.max(length, MIN_PASSWORD)) chars.push(pick(all));
  // Shuffle so the three guaranteed characters are not always first.
  for (let i = chars.length - 1; i > 0; i--) {
    const j = random(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}
