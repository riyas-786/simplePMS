import { Injectable, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { PublicSettings } from './models';

// Company-wide settings every signed-in person may read (the currency, for showing amounts).
@Injectable({ providedIn: 'root' })
export class SettingsService {
  private readonly http = inject(HttpClient);
  private readonly _currency = signal<string | null>(null);
  private readonly _companyName = signal<string | null>(null);
  private requested = false;

  readonly currency = this._currency.asReadonly();
  readonly companyName = this._companyName.asReadonly();

  // After an admin saves new settings, every open screen shows them straight away.
  apply(settings: PublicSettings): void {
    this.requested = true;
    this._currency.set(settings.currency);
    this._companyName.set(settings.companyName);
  }

  // Safe to call from every screen: it only asks the server once.
  load(): void {
    if (this.requested) return;
    this.requested = true;
    this.http.get<PublicSettings>('/api/settings/public').subscribe({
      next: (settings) => {
        this._currency.set(settings.currency);
        this._companyName.set(settings.companyName);
      },
      error: () => {
        this.requested = false; // try again next time a screen asks
      },
    });
  }
}
