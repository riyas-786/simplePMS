import { Routes } from '@angular/router';
import { authGuard, guestGuard, homeGuard, roleGuard } from './core/guards';
import { NAV_ITEMS, STAFF_ROLES, rolesFor } from './core/nav';

const loadPlaceholder = () => import('./features/placeholder/placeholder').then((m) => m.Placeholder);

// Sections that already have a real screen. When you build the next one, add its path here and its route below.
const BUILT = ['/dashboard', '/properties', '/units', '/tenants', '/leases', '/invoices', '/payments', '/reports', '/import', '/maintenance', '/users', '/settings', '/portal'];

// Everything else shares one placeholder page. Roles come from NAV_ITEMS, so the menu and the guards
// can't drift apart.
const placeholderRoutes: Routes = NAV_ITEMS.filter((item) => !BUILT.includes(item.path)).map((item) => ({
  path: item.path.slice(1),
  title: item.label,
  canActivate: [roleGuard(...item.roles)],
  loadComponent: loadPlaceholder,
  data: { heading: item.label },
}));

export const routes: Routes = [
  {
    path: 'login',
    title: 'Sign in',
    canActivate: [guestGuard],
    loadComponent: () => import('./features/login/login').then((m) => m.Login),
  },
  {
    path: '',
    canActivate: [authGuard],
    loadComponent: () => import('./layout/shell').then((m) => m.Shell),
    children: [
      { path: '', pathMatch: 'full', canActivate: [homeGuard], loadComponent: loadPlaceholder },
      {
        path: 'dashboard',
        title: 'Dashboard',
        canActivate: [roleGuard(...STAFF_ROLES)],
        loadComponent: () => import('./features/dashboard/dashboard').then((m) => m.Dashboard),
      },
      {
        path: 'properties',
        title: 'Properties',
        canActivate: [roleGuard(...rolesFor('/properties'))],
        loadComponent: () => import('./features/properties/properties').then((m) => m.Properties),
      },
      {
        path: 'units',
        title: 'Units',
        canActivate: [roleGuard(...rolesFor('/units'))],
        loadComponent: () => import('./features/units/units').then((m) => m.Units),
      },
      {
        path: 'tenants',
        title: 'Tenants',
        canActivate: [roleGuard(...rolesFor('/tenants'))],
        loadComponent: () => import('./features/tenants/tenants').then((m) => m.Tenants),
      },
      {
        path: 'leases',
        title: 'Leases',
        canActivate: [roleGuard(...rolesFor('/leases'))],
        loadComponent: () => import('./features/leases/leases').then((m) => m.Leases),
      },
      {
        path: 'invoices',
        title: 'Invoices',
        canActivate: [roleGuard(...rolesFor('/invoices'))],
        loadComponent: () => import('./features/invoices/invoices').then((m) => m.Invoices),
      },
      {
        path: 'payments',
        title: 'Payments',
        canActivate: [roleGuard(...rolesFor('/payments'))],
        loadComponent: () => import('./features/payments/payments').then((m) => m.Payments),
      },
      {
        path: 'maintenance',
        title: 'Maintenance',
        canActivate: [roleGuard(...rolesFor('/maintenance'))],
        loadComponent: () => import('./features/maintenance/maintenance').then((m) => m.Maintenance),
      },
      {
        path: 'users',
        title: 'Users',
        canActivate: [roleGuard(...rolesFor('/users'))],
        loadComponent: () => import('./features/users/users').then((m) => m.Users),
      },
      {
        path: 'settings',
        title: 'Settings',
        canActivate: [roleGuard(...rolesFor('/settings'))],
        loadComponent: () => import('./features/settings/settings').then((m) => m.Settings),
      },
      {
        path: 'portal',
        title: 'My home',
        canActivate: [roleGuard(...rolesFor('/portal'))],
        loadComponent: () => import('./features/portal/portal').then((m) => m.Portal),
      },
      {
        path: 'import',
        title: 'Import data',
        canActivate: [roleGuard(...rolesFor('/import'))],
        loadComponent: () => import('./features/import/import').then((m) => m.ImportData),
      },
      {
        path: 'reports',
        title: 'Reports',
        canActivate: [roleGuard(...rolesFor('/reports'))],
        loadComponent: () => import('./features/reports/reports').then((m) => m.Reports),
      },
      ...placeholderRoutes,
    ],
  },
  { path: '**', redirectTo: '' },
];
