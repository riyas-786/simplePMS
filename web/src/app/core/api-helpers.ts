import { HttpClient } from '@angular/common/http';
import { Observable, forkJoin, map, of, switchMap } from 'rxjs';
import { Page } from './paging';

// Every row of a list endpoint. The API gives at most 100 per page, so this fetches the other pages too.
export function fetchAllPages<T>(
  http: HttpClient,
  url: string,
  params: Record<string, string> = {},
  maxPages = 20,
): Observable<T[]> {
  const page = (n: number) => http.get<Page<T>>(url, { params: { ...params, page: String(n), limit: '100' } });
  return page(1).pipe(
    switchMap((first) => {
      const last = Math.min(first.meta.pages, maxPages);
      if (last <= 1) return of(first.data);
      const rest = Array.from({ length: last - 1 }, (_, i) => page(i + 2));
      return forkJoin(rest).pipe(map((pages) => [...first.data, ...pages.flatMap((p) => p.data)]));
    }),
  );
}
