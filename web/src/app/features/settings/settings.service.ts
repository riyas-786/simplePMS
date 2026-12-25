import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { AppSettings, SettingsPatch } from '../../core/models';

@Injectable({ providedIn: 'root' })
export class AppSettingsApi {
  private readonly http = inject(HttpClient);

  get(): Observable<AppSettings> {
    return this.http.get<AppSettings>('/api/settings');
  }

  save(patch: SettingsPatch): Observable<AppSettings> {
    return this.http.patch<AppSettings>('/api/settings', patch);
  }
}
