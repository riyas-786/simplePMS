import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import { fetchAllPages } from '../../core/api-helpers';
import { Invoice, Lease, MaintenanceRequest, Payment } from '../../core/models';

// Everything a signed-in tenant can see about themselves. The server only ever returns their own records.
@Injectable({ providedIn: 'root' })
export class PortalService {
  private readonly http = inject(HttpClient);

  leases(): Observable<Lease[]> {
    return this.http.get<{ data: Lease[] }>('/api/leases/mine').pipe(map((r) => r.data));
  }

  invoices(): Observable<Invoice[]> {
    return fetchAllPages<Invoice>(this.http, '/api/invoices/mine');
  }

  payments(): Observable<Payment[]> {
    return fetchAllPages<Payment>(this.http, '/api/payments/mine');
  }

  requests(): Observable<MaintenanceRequest[]> {
    return fetchAllPages<MaintenanceRequest>(this.http, '/api/maintenance/mine');
  }
}
