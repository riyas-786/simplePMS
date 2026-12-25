import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { messageFrom } from '../../core/errors';
import { currencyFormatter, formatDate } from '../../core/format';
import { methodLabel } from '../../core/labels';
import { Payment } from '../../core/models';
import { SettingsService } from '../../core/settings.service';
import { PaymentsService } from './payments.service';

export interface ReceiptDialogData {
  paymentId: string;
  currency: string;
}

@Component({
  selector: 'app-receipt-dialog',
  imports: [MatDialogModule, MatButtonModule, MatIconModule, MatProgressBarModule],
  templateUrl: './receipt-dialog.html',
  styleUrl: './receipt-dialog.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ReceiptDialog {
  private readonly settings = inject(SettingsService);
  protected readonly data = inject<ReceiptDialogData>(MAT_DIALOG_DATA);
  protected readonly money = currencyFormatter(this.data.currency, { maxDecimals: 2 });
  protected readonly formatDate = formatDate;
  protected readonly methodLabel = methodLabel;

  protected readonly payment = signal<Payment | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly company = computed(() => this.settings.companyName() ?? '');

  constructor() {
    this.settings.load();
    inject(PaymentsService)
      .get(this.data.paymentId)
      .pipe(takeUntilDestroyed())
      .subscribe({
        next: (payment) => this.payment.set(payment),
        error: (err: unknown) => this.error.set(messageFrom(err)),
      });
  }

  // The page's print styles (styles.scss) make only this dialog print.
  protected print(): void {
    window.print();
  }
}
