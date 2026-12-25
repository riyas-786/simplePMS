import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpResponse } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import { BackupInfo, BackupList } from '../../core/models';

@Injectable({ providedIn: 'root' })
export class BackupsService {
  private readonly http = inject(HttpClient);

  list(): Observable<BackupList> {
    return this.http.get<BackupList>('/api/backups');
  }

  create(): Observable<BackupInfo> {
    return this.http.post<BackupInfo>('/api/backups', {});
  }

  download(name: string): Observable<{ blob: Blob; filename: string }> {
    return this.http
      .get(`/api/backups/${encodeURIComponent(name)}/download`, { responseType: 'blob', observe: 'response' })
      .pipe(map((res: HttpResponse<Blob>) => ({ blob: res.body as Blob, filename: `${name}.zip` })));
  }

  remove(name: string): Observable<void> {
    return this.http.delete<void>(`/api/backups/${encodeURIComponent(name)}`);
  }
}
