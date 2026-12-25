import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, forkJoin, map } from 'rxjs';
import { PersonRef, Property, PropertyInput, UserSummary } from '../../core/models';
import { Page, cleanParams } from '../../core/paging';

export type PropertyListParams = {
  page: number;
  limit: number;
  search?: string;
  type?: string;
  isActive?: string; // 'true' | 'false' | '' (all)
};

@Injectable({ providedIn: 'root' })
export class PropertiesService {
  private readonly http = inject(HttpClient);

  list(params: PropertyListParams): Observable<Page<Property>> {
    return this.http.get<Page<Property>>('/api/properties', { params: cleanParams(params) });
  }

  create(input: PropertyInput): Observable<Property> {
    return this.http.post<Property>('/api/properties', input);
  }

  update(id: string, patch: Partial<PropertyInput>): Observable<Property> {
    return this.http.patch<Property>(`/api/properties/${id}`, patch);
  }

  remove(id: string): Observable<void> {
    return this.http.delete<void>(`/api/properties/${id}`);
  }

  // People who can manage a property (admins and managers). Only admins may list users.
  managerOptions(): Observable<PersonRef[]> {
    const byRole = (role: string) =>
      this.http.get<Page<UserSummary>>('/api/users', { params: { role, isActive: 'true', limit: 100 } });
    return forkJoin([byRole('manager'), byRole('admin')]).pipe(
      map(([managers, admins]) =>
        [...managers.data, ...admins.data]
          .map((u) => ({ id: u.id, name: u.name, email: u.email }))
          .sort((a, b) => a.name.localeCompare(b.name)),
      ),
    );
  }
}
