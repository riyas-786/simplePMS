import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { PortalUserInput, Tenant, TenantInput, UserSummary } from '../../core/models';
import { Page, cleanParams } from '../../core/paging';

export type TenantListParams = {
  page: number;
  limit: number;
  search?: string;
  isActive?: string; // 'true' | 'false' | '' (all)
};

@Injectable({ providedIn: 'root' })
export class TenantsService {
  private readonly http = inject(HttpClient);

  list(params: TenantListParams): Observable<Page<Tenant>> {
    return this.http.get<Page<Tenant>>('/api/tenants', { params: cleanParams(params) });
  }

  create(input: TenantInput): Observable<Tenant> {
    return this.http.post<Tenant>('/api/tenants', input);
  }

  update(id: string, patch: Partial<TenantInput>): Observable<Tenant> {
    return this.http.patch<Tenant>(`/api/tenants/${id}`, patch);
  }

  remove(id: string): Observable<void> {
    return this.http.delete<void>(`/api/tenants/${id}`);
  }

  // Portal access: a login (a user with the "tenant" role), linked to the tenant. Admin only.
  createPortalUser(input: PortalUserInput): Observable<UserSummary> {
    return this.http.post<UserSummary>('/api/users', input);
  }

  deactivateUser(userId: string): Observable<void> {
    return this.http.delete<void>(`/api/users/${userId}`);
  }
}
