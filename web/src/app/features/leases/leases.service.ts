import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import { fetchAllPages } from '../../core/api-helpers';
import { Lease, LeaseInput, RenewInput, TerminateInput, Tenant, Unit } from '../../core/models';
import { Page, cleanParams } from '../../core/paging';
import { rentPeriodOf } from '../../core/rent';
import { UnitOption } from './lease-form';

export type LeaseListParams = {
  page: number;
  limit: number;
  tenant?: string;
  unit?: string;
  status?: string;
  expiringInDays?: string;
};

export interface TenantOption {
  id: string;
  name: string;
  phone: string;
}

@Injectable({ providedIn: 'root' })
export class LeasesService {
  private readonly http = inject(HttpClient);

  list(params: LeaseListParams): Observable<Page<Lease>> {
    return this.http.get<Page<Lease>>('/api/leases', { params: cleanParams(params) });
  }

  create(input: LeaseInput): Observable<Lease> {
    return this.http.post<Lease>('/api/leases', input);
  }

  update(id: string, patch: LeaseInput): Observable<Lease> {
    return this.http.patch<Lease>(`/api/leases/${id}`, patch);
  }

  remove(id: string): Observable<void> {
    return this.http.delete<void>(`/api/leases/${id}`);
  }

  activate(id: string): Observable<Lease> {
    return this.http.post<Lease>(`/api/leases/${id}/activate`, {});
  }

  terminate(id: string, body: TerminateInput): Observable<Lease> {
    return this.http.post<Lease>(`/api/leases/${id}/terminate`, body);
  }

  renew(id: string, body: RenewInput): Observable<Lease> {
    return this.http.post<Lease>(`/api/leases/${id}/renew`, body);
  }

  // Every unit, for the picker (a lease can be drafted ahead of time for a unit that is still occupied).
  unitOptions(): Observable<UnitOption[]> {
    return fetchAllPages<Unit>(this.http, '/api/units').pipe(
      map((units) =>
        units.map((u) => ({
          id: u.id,
          unitNumber: u.unitNumber,
          status: u.status,
          rentAmount: u.rentAmount,
          rentPeriod: rentPeriodOf(u),
          depositAmount: u.depositAmount,
          propertyId: u.property.id,
          propertyName: u.property.name,
        })),
      ),
    );
  }

  // Current tenants only, A to Z.
  tenantOptions(): Observable<TenantOption[]> {
    return fetchAllPages<Tenant>(this.http, '/api/tenants', { isActive: 'true' }).pipe(
      map((tenants) =>
        tenants.map((t) => ({ id: t.id, name: t.name, phone: t.phone })).sort((a, b) => a.name.localeCompare(b.name)),
      ),
    );
  }
}
