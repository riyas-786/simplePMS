import {
  EMAIL_PATTERN,
  ROLE_FILTERS,
  STAFF_ROLE_OPTIONS,
  STATUS_FILTERS,
  canChangeRole,
  canSwitchOff,
  canSwitchOn,
  createPayload,
  generatePassword,
  isSelf,
  roleLabel,
  updatePayload,
} from './users-form';
import type { User } from '../../core/models';

const user = (over: Partial<User> = {}): User => ({
  id: 'u1',
  name: 'Omar Khan',
  email: 'omar@example.com',
  role: 'manager',
  phone: '050 123 4567',
  isActive: true,
  ...over,
});

describe('user roles', () => {
  it('names every role, tenants included', () => {
    expect(roleLabel('admin')).toBe('Administrator');
    expect(roleLabel('maintenance')).toBe('Maintenance');
    expect(roleLabel('tenant')).toBe('Tenant');
  });

  it('only offers staff roles when making a login, but can filter by tenants too', () => {
    expect(STAFF_ROLE_OPTIONS.map((r) => r.value)).toEqual(['admin', 'manager', 'accountant', 'maintenance']);
    expect(ROLE_FILTERS.map((r) => r.value)).toContain('tenant');
  });

  it('lists active logins first', () => {
    expect(STATUS_FILTERS[0]).toEqual({ value: 'true', label: 'Active logins' });
  });
});

describe('who can be changed', () => {
  const me = { id: 'me' };

  it('stops people switching themselves off or changing their own role', () => {
    expect(isSelf(user({ id: 'me' }), me)).toBe(true);
    expect(isSelf(user(), me)).toBe(false);
    expect(isSelf(user(), null)).toBe(false);
    expect(canSwitchOff(user({ id: 'me' }), me)).toBe(false);
    expect(canChangeRole(user({ id: 'me' }), me)).toBe(false);
  });

  it('lets an admin switch other active logins off and switched-off ones back on', () => {
    expect(canSwitchOff(user(), me)).toBe(true);
    expect(canSwitchOff(user({ isActive: false }), me)).toBe(false);
    expect(canSwitchOn(user({ isActive: false }))).toBe(true);
    expect(canSwitchOn(user())).toBe(false);
  });

  it('keeps a tenant login a tenant login', () => {
    expect(canChangeRole(user({ role: 'tenant' }), me)).toBe(false);
    expect(canChangeRole(user(), me)).toBe(true);
  });
});

describe('the user form', () => {
  it('trims, lower-cases the email and leaves out a blank phone', () => {
    expect(createPayload({ name: ' Omar ', email: ' Omar@Example.COM ', phone: ' ', role: 'accountant', password: 'abcd1234' })).toEqual({
      name: 'Omar',
      email: 'omar@example.com',
      role: 'accountant',
      password: 'abcd1234',
    });
    expect(createPayload({ name: 'O', email: 'o@x.co', phone: ' 050 ', role: 'admin', password: 'abcd1234' }).phone).toBe('050');
  });

  it('checks the shape of an email', () => {
    expect(EMAIL_PATTERN.test('a@b.co')).toBe(true);
    expect(EMAIL_PATTERN.test('a@b')).toBe(false);
    expect(EMAIL_PATTERN.test('a b@c.co')).toBe(false);
  });

  it('sends only what changed when editing', () => {
    const before = user();
    expect(updatePayload(before, { name: 'Omar Khan', phone: '050 123 4567', role: 'manager' })).toEqual({});
    expect(updatePayload(before, { name: ' Omar K. ', phone: '', role: 'accountant' })).toEqual({
      name: 'Omar K.',
      phone: '',
      role: 'accountant',
    });
    expect(updatePayload(user({ phone: undefined }), { name: 'Omar Khan', phone: '', role: 'manager' })).toEqual({});
  });
});

describe('generated passwords', () => {
  // A predictable "random" source so the test is repeatable.
  const counter = () => {
    let n = 7;
    return (max: number) => (n = (n * 31 + 11) % 100003) % max;
  };

  it('is long enough and has a lower-case letter, a capital and a digit', () => {
    const next = counter();
    for (let i = 0; i < 50; i++) {
      const p = generatePassword(next);
      expect(p.length).toBe(12);
      expect(/[a-z]/.test(p)).toBe(true);
      expect(/[A-Z]/.test(p)).toBe(true);
      expect(/[0-9]/.test(p)).toBe(true);
      expect(/[0OIl1]/.test(p)).toBe(false);
    }
  });

  it('never goes below the 8 characters the server needs', () => {
    expect(generatePassword(counter(), 3).length).toBe(8);
  });

  it('uses the browser random source by default and gives a different one each time', () => {
    const a = generatePassword();
    const b = generatePassword();
    expect(a.length).toBe(12);
    expect(a === b).toBe(false);
  });
});
