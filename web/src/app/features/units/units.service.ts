import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, forkJoin, map, of, switchMap } from 'rxjs';
import { Property, Unit, UnitInput } from '../../core/models';
import { Page, cleanParams } from '../../core/paging';

export type UnitListParams = {
  page: number;
  limit: number;
  search?: string;
  property?: string;
  status?: string;
  bedrooms?: string;
};

export interface PropertyOption {
  id: string;
  name: string;
  isActive: boolean;
}

@Injectable({ providedIn: 'root' })
export class UnitsService {
  private readonly http = inject(HttpClient);

  list(params: UnitListParams): Observable<Page<Unit>> {
    return this.http.get<Page<Unit>>('/api/units', { params: cleanParams(params) });
  }

  create(input: UnitInput): Observable<Unit> {
    return this.http.post<Unit>('/api/units', input);
  }

  update(id: string, patch: Partial<UnitInput>): Observable<Unit> {
    return this.http.patch<Unit>(`/api/units/${id}`, patch);
  }

  remove(id: string): Observable<void> {
    return this.http.delete<void>(`/api/units/${id}`);
  }

  // Every property (the API gives at most 100 per page, so fetch the rest if there are more).
  propertyOptions(): Observable<PropertyOption[]> {
    const page = (n: number) => this.http.get<Page<Property>>('/api/properties', { params: { page: n, limit: 100 } });
    return page(1).pipe(
      switchMap((first) => {
        const lastPage = Math.min(first.meta.pages, 20);
        if (lastPage <= 1) return of(first.data);
        const rest = Array.from({ length: lastPage - 1 }, (_, i) => page(i + 2));
        return forkJoin(rest).pipe(map((pages) => [...first.data, ...pages.flatMap((p) => p.data)]));
      }),
      map((list) =>
        list.map((p) => ({ id: p.id, name: p.name, isActive: p.isActive })).sort((a, b) => a.name.localeCompare(b.name)),
      ),
    );
  }
}
