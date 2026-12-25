import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import { PaymentMethod } from '../../core/models';
import { filenameFromDisposition } from './reports-form';

export interface OccupancyRow {
  propertyId: string;
  property: string;
  total: number;
  occupied: number;
  vacant: number;
  maintenance: number;
  potentialRent: number;
  vacantRent: number;
  occupancyRate: number;
}
export interface OccupancyReport {
  properties: OccupancyRow[];
  totals: Omit<OccupancyRow, 'propertyId' | 'property'>;
}

export interface RentRollRow {
  leaseId: string;
  property: string;
  unit: string;
  tenant: string;
  startDate: string;
  endDate: string;
  paymentFrequency: string;
  monthlyRent: number; // the rent per month, whatever it was agreed in
  rentAmount?: number;
  rentPeriod?: 'daily' | 'monthly' | 'yearly';
  deposit: number;
  outstanding: number;
}
export interface RentRollReport {
  asOf: string;
  rows: RentRollRow[];
  totals: { leases: number; monthlyRent: number; deposits: number; outstanding: number };
}

export type IncomeGroup = 'month' | 'property' | 'method';
export interface IncomeRow {
  month?: string;
  property?: string;
  method?: PaymentMethod;
  collected: number;
  payments: number;
  billed?: number;
  billedCollected?: number;
  collectionRate?: number | null;
}
export interface IncomeReport {
  from: string;
  to: string;
  groupBy: IncomeGroup;
  rows: IncomeRow[];
  totals: { collected: number; payments: number; billed?: number; billedCollected?: number };
}

export interface AgingBucket {
  key: string;
  label: string;
  count: number;
  amount: number;
}
export interface AgingReport {
  asOf: string;
  total: number;
  overdueTotal: number;
  count: number;
  buckets: AgingBucket[];
  tenants: { tenantId: string; name: string; total: number; invoices: number; oldestDaysOverdue: number }[];
}

export interface MaintenanceReport {
  from: string;
  to: string;
  created: number;
  byStatus: Record<string, number>;
  byCategory: Record<string, number>;
  byPriority: Record<string, number>;
  resolved: { count: number; avgResolutionDays: number | null; actualCost: number; chargedToTenants: number };
  backlog: { openNow: number; openOlderThan7Days: number };
}

export type CsvReport = 'rent-roll' | 'income' | 'aging';

@Injectable({ providedIn: 'root' })
export class ReportsService {
  private readonly http = inject(HttpClient);

  private params(values: Record<string, string | undefined>): HttpParams {
    let params = new HttpParams();
    for (const [key, value] of Object.entries(values)) if (value) params = params.set(key, value);
    return params;
  }

  occupancy(property: string): Observable<OccupancyReport> {
    return this.http.get<OccupancyReport>('/api/reports/occupancy', { params: this.params({ property }) });
  }

  rentRoll(property: string): Observable<RentRollReport> {
    return this.http.get<RentRollReport>('/api/reports/rent-roll', { params: this.params({ property }) });
  }

  income(range: { from?: string; to?: string }, groupBy: IncomeGroup): Observable<IncomeReport> {
    return this.http.get<IncomeReport>('/api/reports/income', { params: this.params({ ...range, groupBy }) });
  }

  aging(): Observable<AgingReport> {
    return this.http.get<AgingReport>('/api/reports/aging');
  }

  maintenance(range: { from?: string; to?: string }): Observable<MaintenanceReport> {
    return this.http.get<MaintenanceReport>('/api/reports/maintenance', { params: this.params(range) });
  }

  // The same report as a spreadsheet file. The sign-in travels with the request, so it cannot be a plain link.
  csv(report: CsvReport, query: Record<string, string | undefined>): Observable<{ blob: Blob; filename: string }> {
    return this.http
      .get(`/api/reports/${report}`, {
        params: this.params({ ...query, format: 'csv' }),
        responseType: 'blob',
        observe: 'response',
      })
      .pipe(
        map((res) => ({
          blob: res.body as Blob,
          filename: filenameFromDisposition(res.headers.get('Content-Disposition'), `${report}.csv`),
        })),
      );
  }
}

// Hands a downloaded file to the browser.
export function saveFile(file: { blob: Blob; filename: string }): void {
  const url = URL.createObjectURL(file.blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = file.filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
