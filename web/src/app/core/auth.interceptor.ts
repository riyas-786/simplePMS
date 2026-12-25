import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, from, switchMap, throwError } from 'rxjs';
import { AuthService } from './auth.service';

// These carry their own credentials (or none) and must never trigger a refresh loop.
const AUTH_ENDPOINTS = /^\/api\/auth\/(login|refresh|logout)(\?|$)/;

export const authInterceptor: HttpInterceptorFn = (req, next) => {
  if (!req.url.startsWith('/api/') || AUTH_ENDPOINTS.test(req.url)) return next(req);

  const auth = inject(AuthService);
  const withToken = (token: string | null) =>
    token ? req.clone({ setHeaders: { Authorization: `Bearer ${token}` } }) : req;

  return next(withToken(auth.token())).pipe(
    catchError((err: unknown) => {
      if (!(err instanceof HttpErrorResponse) || err.status !== 401) return throwError(() => err);

      // The access token expired (or we just reloaded): get a new one and retry the request once.
      return from(auth.refresh()).pipe(
        catchError((refreshErr: unknown) => {
          auth.handleSessionExpired();
          return throwError(() => refreshErr);
        }),
        switchMap((token) => next(withToken(token))),
      );
    }),
  );
};
