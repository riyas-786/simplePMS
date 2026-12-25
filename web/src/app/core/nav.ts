import type { Role } from './models';

export interface NavItem {
  label: string;
  path: string;
  icon: string;
  roles: Role[];
}

export const STAFF_ROLES: Role[] = ['admin', 'manager', 'accountant'];

// Single source of truth for the sidebar AND the route guards in app.routes.ts.
export const NAV_ITEMS: NavItem[] = [
  { label: 'Dashboard', path: '/dashboard', icon: 'dashboard', roles: STAFF_ROLES },
  { label: 'Properties', path: '/properties', icon: 'apartment', roles: [...STAFF_ROLES, 'maintenance'] },
  { label: 'Units', path: '/units', icon: 'meeting_room', roles: [...STAFF_ROLES, 'maintenance'] },
  { label: 'Tenants', path: '/tenants', icon: 'groups', roles: STAFF_ROLES },
  { label: 'Leases', path: '/leases', icon: 'description', roles: STAFF_ROLES },
  { label: 'Invoices', path: '/invoices', icon: 'receipt_long', roles: STAFF_ROLES },
  { label: 'Payments', path: '/payments', icon: 'payments', roles: STAFF_ROLES },
  { label: 'Reports', path: '/reports', icon: 'bar_chart', roles: STAFF_ROLES },
  { label: 'Import', path: '/import', icon: 'upload_file', roles: ['admin', 'manager'] },
  { label: 'Maintenance', path: '/maintenance', icon: 'build', roles: [...STAFF_ROLES, 'maintenance'] },
  { label: 'Users', path: '/users', icon: 'manage_accounts', roles: ['admin'] },
  { label: 'Settings', path: '/settings', icon: 'settings', roles: ['admin'] },
  { label: 'My home', path: '/portal', icon: 'home', roles: ['tenant'] },
];

// True when the role is one of the allowed ones. Safe with a missing role.
export const can = (role: Role | null | undefined, ...allowed: Role[]): boolean =>
  role !== null && role !== undefined && allowed.includes(role);

// The roles allowed to open a section, from the same list the menu uses.
export const rolesFor = (path: string): Role[] => NAV_ITEMS.find((item) => item.path === path)?.roles ?? [];

export function navFor(role: Role | null | undefined): NavItem[] {
  return role ? NAV_ITEMS.filter((item) => item.roles.includes(role)) : [];
}

// Where each role lands after signing in. Every target must be reachable by that role.
export function homeFor(role: Role | null | undefined): string {
  switch (role) {
    case 'tenant':
      return '/portal';
    case 'maintenance':
      return '/maintenance';
    case 'admin':
    case 'manager':
    case 'accountant':
      return '/dashboard';
    default:
      return '/login';
  }
}

// Only follow same-site paths after login, so a crafted ?returnUrl= can't bounce people to another site.
export function safeReturnUrl(url: string | null | undefined, fallback: string): string {
  if (!url || !url.startsWith('/') || url.startsWith('//') || url.startsWith('/\\') || url.startsWith('/login')) {
    return fallback;
  }
  return url;
}
