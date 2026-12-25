import { Injectable, computed, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Router } from '@angular/router';
import { Observable, firstValueFrom, map, tap } from 'rxjs';
import { AuthResponse, Role, User } from './models';

// Security model:
//  - the short-lived access token lives only in memory (never localStorage), so scripts can't read it from storage;
//  - the long-lived refresh token is an httpOnly cookie the browser sends to /api/auth only.
// After a page reload the access token is gone, so the app restores the session through the refresh cookie.
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);

  private accessToken: string | null = null;
  private refreshing: Promise<string> | null = null;
  private readonly _user = signal<User | null>(null);

  readonly user = this._user.asReadonly();
  readonly isAuthenticated = computed(() => this._user() !== null);
  readonly role = computed<Role | null>(() => this._user()?.role ?? null);

  token(): string | null {
    return this.accessToken;
  }

  login(email: string, password: string): Observable<User> {
    return this.http
      .post<AuthResponse>('/api/auth/login', { email, password }, { withCredentials: true })
      .pipe(
        tap((res) => this.setSession(res)),
        map((res) => res.user),
      );
  }

  // Concurrent callers share one request. This matters: the server rotates refresh tokens and treats
  // a second use of the same token as theft, which would sign the user out everywhere.
  refresh(): Promise<string> {
    this.refreshing ??= this.requestRefresh()
      .then((res) => {
        this.setSession(res);
        return res.accessToken;
      })
      .finally(() => {
        this.refreshing = null;
      });
    return this.refreshing;
  }

  // Runs at startup (see app.config.ts). Not being signed in is a normal outcome, not an error.
  async restoreSession(): Promise<void> {
    try {
      await this.refresh();
    } catch {
      this.clear();
    }
  }

  async logout(): Promise<void> {
    try {
      await firstValueFrom(this.http.post<void>('/api/auth/logout', {}, { withCredentials: true }));
    } catch {
      // Even if the server can't be reached, drop the local session.
    }
    this.clear();
    await this.router.navigate(['/login']);
  }

  // Called by the interceptor when a refresh fails: the session is really over.
  handleSessionExpired(): void {
    this.clear();
    if (!this.router.url.startsWith('/login')) {
      void this.router.navigate(['/login'], { queryParams: { returnUrl: this.router.url } });
    }
  }

  private requestRefresh(): Promise<AuthResponse> {
    const call = () =>
      firstValueFrom(this.http.post<AuthResponse>('/api/auth/refresh', {}, { withCredentials: true }));
    // A browser-wide lock lets tabs take turns, so two tabs never present the same refresh cookie at once.
    return typeof navigator !== 'undefined' && 'locks' in navigator
      ? navigator.locks.request('simplepms-auth-refresh', call)
      : call();
  }

  private setSession(res: AuthResponse): void {
    this.accessToken = res.accessToken;
    this._user.set(res.user);
  }

  private clear(): void {
    this.accessToken = null;
    this._user.set(null);
  }
}
