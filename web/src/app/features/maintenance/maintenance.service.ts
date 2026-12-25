import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import { fetchAllPages } from '../../core/api-helpers';
import {
  Assignee,
  MaintenanceAssignInput,
  MaintenanceChargeInput,
  MaintenanceCreateInput,
  MaintenanceRequest,
  MaintenanceStatusInput,
  MaintenanceUpdateInput,
  Unit,
} from '../../core/models';
import { Page, cleanParams } from '../../core/paging';

export type MaintenanceListParams = {
  page: number;
  limit: number;
  search?: string;
  status?: string;
  open?: string;
  unassigned?: string;
  priority?: string;
  category?: string;
  property?: string;
  assignedTo?: string;
  sort?: string;
};

export interface UnitOption {
  id: string;
  unitNumber: string;
}

@Injectable({ providedIn: 'root' })
export class MaintenanceService {
  private readonly http = inject(HttpClient);

  list(params: MaintenanceListParams): Observable<Page<MaintenanceRequest>> {
    return this.http.get<Page<MaintenanceRequest>>('/api/maintenance', { params: cleanParams(params) });
  }

  // One request with its comments and history.
  get(id: string): Observable<MaintenanceRequest> {
    return this.http.get<MaintenanceRequest>(`/api/maintenance/${id}`);
  }

  create(input: MaintenanceCreateInput): Observable<MaintenanceRequest> {
    return this.http.post<MaintenanceRequest>('/api/maintenance', input);
  }

  update(id: string, patch: MaintenanceUpdateInput): Observable<MaintenanceRequest> {
    return this.http.patch<MaintenanceRequest>(`/api/maintenance/${id}`, patch);
  }

  assign(id: string, input: MaintenanceAssignInput): Observable<MaintenanceRequest> {
    return this.http.post<MaintenanceRequest>(`/api/maintenance/${id}/assign`, input);
  }

  setStatus(id: string, input: MaintenanceStatusInput): Observable<MaintenanceRequest> {
    return this.http.post<MaintenanceRequest>(`/api/maintenance/${id}/status`, input);
  }

  comment(id: string, message: string, internal: boolean): Observable<MaintenanceRequest> {
    return this.http.post<MaintenanceRequest>(`/api/maintenance/${id}/comments`, { message, internal });
  }

  chargeTenant(id: string, input: MaintenanceChargeInput): Observable<MaintenanceRequest> {
    return this.http.post<MaintenanceRequest>(`/api/maintenance/${id}/charge-tenant`, input);
  }

  // Active maintenance staff, for "Assign to".
  assignees(): Observable<Assignee[]> {
    return this.http.get<Assignee[]>('/api/maintenance/assignees');
  }

  // The units of one property, for the "New request" form.
  unitsOf(propertyId: string): Observable<UnitOption[]> {
    return fetchAllPages<Unit>(this.http, '/api/units', { property: propertyId }).pipe(
      map((units) =>
        units
          .map((u) => ({ id: u.id, unitNumber: u.unitNumber }))
          .sort((a, b) => a.unitNumber.localeCompare(b.unitNumber, undefined, { numeric: true })),
      ),
    );
  }
}
