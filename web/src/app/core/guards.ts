import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from './auth.service';
import { Role } from './models';
import { homeFor } from './nav';

// Signed-in users only; others go to the login page and come back afterwards.
export const authGuard: CanActivateFn = (_route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  return auth.isAuthenticated() || router.createUrlTree(['/login'], { queryParams: { returnUrl: state.url } });
};

// The login page is for signed-out users only.
export const guestGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  return auth.isAuthenticated() ? router.parseUrl(homeFor(auth.role())) : true;
};

// Limits a route to certain roles. The API enforces the same rules; this only keeps people off pages
// that would just show errors.
export const roleGuard =
  (...roles: Role[]): CanActivateFn =>
  () => {
    const auth = inject(AuthService);
    const router = inject(Router);
    const role = auth.role();
    return (role !== null && roles.includes(role)) || router.parseUrl(homeFor(role));
  };

// "/" sends each role to its own landing page.
export const homeGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  return inject(Router).parseUrl(homeFor(auth.role()));
};
