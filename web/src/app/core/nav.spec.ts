import { NAV_ITEMS, can, homeFor, navFor, rolesFor, safeReturnUrl } from './nav';
import type { Role } from './models';

const ROLES: Role[] = ['admin', 'manager', 'accountant', 'tenant', 'maintenance'];

describe('navigation', () => {
  it('shows each role only the sections it can open', () => {
    const labels = (role: Role) => navFor(role).map((i) => i.label);
    expect(labels('admin')).toContain('Users');
    expect(labels('admin')).toContain('Dashboard');
    expect(labels('manager')).not.toContain('Users');
    expect(labels('accountant')).toContain('Invoices');
    expect(labels('accountant')).toContain('Reports');
    expect(labels('manager')).toContain('Reports');
    expect(labels('maintenance')).not.toContain('Reports');
    expect(labels('admin')).toContain('Import');
    expect(labels('manager')).toContain('Import');
    expect(labels('accountant')).not.toContain('Import');
    expect(labels('tenant')).not.toContain('Import');
    expect(labels('tenant')).not.toContain('Reports');
    expect(labels('maintenance')).toEqual(['Properties', 'Units', 'Maintenance']);
    expect(labels('tenant')).toEqual(['My home']);
    expect(navFor(null)).toEqual([]);
  });

  it('every role lands on a page it is allowed to open', () => {
    for (const role of ROLES) {
      const home = homeFor(role);
      const item = NAV_ITEMS.find((i) => i.path === home);
      expect(item).toBeTruthy();
      expect(item?.roles).toContain(role);
    }
    expect(homeFor(null)).toBe('/login');
  });

  it('nav paths are unique', () => {
    const paths = NAV_ITEMS.map((i) => i.path);
    expect(new Set(paths).size).toBe(paths.length);
  });

  it('only follows safe same-site return URLs', () => {
    expect(safeReturnUrl('/leases?status=active', '/dashboard')).toBe('/leases?status=active');
    expect(safeReturnUrl(null, '/dashboard')).toBe('/dashboard');
    expect(safeReturnUrl('', '/dashboard')).toBe('/dashboard');
    expect(safeReturnUrl('https://evil.example', '/dashboard')).toBe('/dashboard');
    expect(safeReturnUrl('//evil.example', '/dashboard')).toBe('/dashboard');
    expect(safeReturnUrl('/\\evil.example', '/dashboard')).toBe('/dashboard');
    expect(safeReturnUrl('/login', '/dashboard')).toBe('/dashboard');
    expect(safeReturnUrl('javascript:alert(1)', '/dashboard')).toBe('/dashboard');
  });

  it('can() checks a role against a list and is safe with no role', () => {
    expect(can('admin', 'admin', 'manager')).toBe(true);
    expect(can('tenant', 'admin', 'manager')).toBe(false);
    expect(can(null, 'admin')).toBe(false);
    expect(can(undefined, 'admin')).toBe(false);
  });

  it('rolesFor() reads the roles of a menu section', () => {
    expect(rolesFor('/properties')).toContain('maintenance');
    expect(rolesFor('/users')).toEqual(['admin']);
    expect(rolesFor('/does-not-exist')).toEqual([]);
  });
});
