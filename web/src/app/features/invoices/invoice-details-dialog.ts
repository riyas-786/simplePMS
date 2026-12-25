import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { messageFrom } from '../../core/errors';
import { currencyFormatter, formatDate, formatWhen } from '../../core/format';
import { methodLabel } from '../../core/labels';
import { Invoice, InvoiceDetail } from '../../core/models';
import { invoiceTitle, lineTypeLabel, statusLabel } from './invoice-form';
import { InvoicesService } from './invoices.service';

export interface InvoiceDetailsData {
  invoice: Invoice;
  currency: string;
}

@Component({
  selector: 'app-invoice-details-dialog',
  imports: [MatDialogModule, MatButtonModule, MatProgressBarModule],
  templateUrl: './invoice-details-dialog.html',
  styleUrl: './invoice-details-dialog.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class InvoiceDetailsDialog {
  protected readonly data = inject<InvoiceDetailsData>(MAT_DIALOG_DATA);
  protected readonly money = currencyFormatter(this.data.currency, { maxDecimals: 2 });
  protected readonly formatDate = formatDate;
  protected readonly formatWhen = formatWhen;
  protected readonly statusLabel = statusLabel;
  protected readonly lineTypeLabel = lineTypeLabel;
  protected readonly methodLabel = methodLabel;
  protected readonly invoiceTitle = invoiceTitle;

  // The list row is shown straight away; the payments arrive a moment later.
  protected readonly detail = signal<InvoiceDetail | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly shown = computed<Invoice>(() => this.detail() ?? this.data.invoice);

  constructor() {
    inject(InvoicesService)
      .get(this.data.invoice.id)
      .pipe(takeUntilDestroyed())
      .subscribe({
        next: (detail) => this.detail.set(detail),
        error: (err: unknown) => this.error.set(messageFrom(err)),
      });
  }
}
