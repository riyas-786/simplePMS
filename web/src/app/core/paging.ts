export interface PageMeta {
  page: number;
  limit: number;
  total: number;
  pages: number;
}

// What every list endpoint of the API returns.
export interface Page<T> {
  data: T[];
  meta: PageMeta;
}

// Query-string values for a list call: drops empty ones, keeps 0 and false.
export function cleanParams(params: Record<string, string | number | boolean | null | undefined>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(params)) {
    if (value === null || value === undefined || value === '') continue;
    out[key] = String(value);
  }
  return out;
}
