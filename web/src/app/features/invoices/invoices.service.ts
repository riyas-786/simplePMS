import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import { fetchAllPages } from '../../core/api-helpers';
import { GenerateResult, Invoice, InvoiceDetail, InvoiceInput, Lease } from '../../core/models';
import { Page, cleanParams } from '../../core/paging';
import { LeaseOption, leaseOptionText } from './invoice-form';

export type InvoiceListParams = {
  page: number;
  limit: number;
  search?: string;
  status?: string;
  overdue?: string;
  type?: string;
  tenant?: string;
  lease?: string;
  dueFrom?: string;
  dueTo?: string;
};

@Injectable({ providedIn: 'root' })
export class InvoicesService {
  private readonly http = inject(HttpClient);

  list(params: InvoiceListParams): Observable<Page<Invoice>> {
    return this.http.get<Page<Invoice>>('/api/invoices', { params: cleanParams(params) });
  }

  // One invoice together with its payments.
  get(id: string): Observable<InvoiceDetail> {
    return this.http.get<InvoiceDetail>(`/api/invoices/${id}`);
  }

  createCharge(input: InvoiceInput): Observable<Invoice> {
    return this.http.post<Invoice>('/api/invoices', input);
  }

  update(id: string, patch: InvoiceInput): Observable<Invoice> {
    return this.http.patch<Invoice>(`/api/invoices/${id}`, patch);
  }

  // A WhatsApp link with the reminder already written.
  whatsapp(id: string): Observable<{ to: string; url: string; kind: 'upcoming' | 'overdue' }> {
    return this.http.get<{ to: string; url: string; kind: 'upcoming' | 'overdue' }>(`/api/invoices/${id}/whatsapp`);
  }

  // Emails the tenant a reminder about this invoice right now.
  remind(id: string): Observable<{ sentTo: string; kind: 'upcoming' | 'overdue' }> {
    return this.http.post<{ sentTo: string; kind: 'upcoming' | 'overdue' }>(`/api/invoices/${id}/remind`, {});
  }

  cancel(id: string, reason: string): Observable<Invoice> {
    return this.http.post<Invoice>(`/api/invoices/${id}/void`, { reason });
  }

  // Creates any rent invoices that are due now (the server also does this every night).
  generate(): Observable<GenerateResult> {
    return this.http.post<GenerateResult>('/api/invoices/generate', {});
  }

  // Leases a charge can be raised on: every lease that has started, by tenant name.
  leaseOptions(): Observable<LeaseOption[]> {
    return fetchAllPages<Lease>(this.http, '/api/leases').pipe(
      map((leases) =>
        leases
          .filter((l) => l.status !== 'draft')
          .map((l) => ({ id: l.id, label: leaseOptionText(l), status: l.status }))
          .sort((a, b) => a.label.localeCompare(b.label)),
      ),
    );
  }
}
