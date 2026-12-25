import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { DataHealth, ImportKind, ImportReport, ImportResult, ImportTemplate } from '../../core/models';

@Injectable({ providedIn: 'root' })
export class ImportApi {
  private readonly http = inject(HttpClient);
  private readonly csv = { 'Content-Type': 'text/csv' };

  template(kind: ImportKind): Observable<ImportTemplate> {
    return this.http.get<ImportTemplate>(`/api/import/${kind}/template`);
  }

  // Reads the file against what is already saved. Changes nothing.
  check(kind: ImportKind, text: string): Observable<ImportReport> {
    return this.http.post<ImportReport>(`/api/import/${kind}`, text, { params: { dryRun: 'true' }, headers: this.csv });
  }

  run(kind: ImportKind, text: string): Observable<ImportResult> {
    return this.http.post<ImportResult>(`/api/import/${kind}`, text, { headers: this.csv });
  }

  health(): Observable<DataHealth> {
    return this.http.get<DataHealth>('/api/import/health');
  }
}
