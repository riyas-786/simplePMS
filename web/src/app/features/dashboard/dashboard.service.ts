import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { DashboardData, IncomeReport } from '../../core/models';

@Injectable({ providedIn: 'root' })
export class DashboardService {
  private readonly http = inject(HttpClient);

  dashboard(): Observable<DashboardData> {
    return this.http.get<DashboardData>('/api/reports/dashboard');
  }

  // Defaults to the last 12 months, grouped by month.
  income(): Observable<IncomeReport> {
    return this.http.get<IncomeReport>('/api/reports/income');
  }
}
