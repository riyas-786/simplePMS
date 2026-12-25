import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, forkJoin, map } from 'rxjs';
import { fetchAllPages } from '../../core/api-helpers';
import { Invoice, Payment, PaymentInput, PaymentResult } from '../../core/models';
import { Page, cleanParams } from '../../core/paging';
import { UnpaidInvoiceOption, optionFromInvoice } from './payment-form';

export type PaymentListParams = {
  page: number;
  limit: number;
  status?: string;
  method?: string;
  invoice?: string;
  tenant?: string;
  lease?: string;
  from?: string;
  to?: string;
};

@Injectable({ providedIn: 'root' })
export class PaymentsService {
  private readonly http = inject(HttpClient);

  list(params: PaymentListParams): Observable<Page<Payment>> {
    return this.http.get<Page<Payment>>('/api/payments', { params: cleanParams(params) });
  }

  get(id: string): Observable<Payment> {
    return this.http.get<Payment>(`/api/payments/${id}`);
  }

  record(input: PaymentInput): Observable<PaymentResult> {
    return this.http.post<PaymentResult>('/api/payments', input);
  }

  // Keeps the payment in the records, marked as reversed, and puts the amount back on the invoice.
  reverse(id: string, reason: string): Observable<PaymentResult> {
    return this.http.post<PaymentResult>(`/api/payments/${id}/reverse`, { reason });
  }

  // Invoices that can still take a payment: unpaid and partly paid.
  unpaidInvoices(): Observable<UnpaidInvoiceOption[]> {
    const byStatus = (status: string) => fetchAllPages<Invoice>(this.http, '/api/invoices', { status });
    return forkJoin([byStatus('open'), byStatus('partially_paid')]).pipe(
      map(([open, partial]) => [...open, ...partial].filter((i) => i.balance > 0).map(optionFromInvoice)),
    );
  }
}
