import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { messageFrom } from '../../core/errors';
import { currencyFormatter } from '../../core/format';
import { Payment, PaymentResult } from '../../core/models';
import { PaymentsService } from './payments.service';

export interface ReverseDialogData {
  payment: Payment;
  currency: string;
}

@Component({
  selector: 'app-reverse-payment-dialog',
  imports: [
    ReactiveFormsModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    MatButtonModule,
    MatIconModule,
    MatProgressSpinnerModule,
  ],
  templateUrl: './reverse-dialog.html',
  styleUrl: './reverse-dialog.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ReversePaymentDialog {
  private readonly api = inject(PaymentsService);
  private readonly ref = inject<MatDialogRef<ReversePaymentDialog, PaymentResult>>(MatDialogRef);
  protected readonly data = inject<ReverseDialogData>(MAT_DIALOG_DATA);
  protected readonly money = currencyFormatter(this.data.currency, { maxDecimals: 2 });

  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly form = inject(NonNullableFormBuilder).group({
    reason: ['', [Validators.required, Validators.maxLength(500)]],
  });

  protected save(): void {
    if (this.saving()) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.saving.set(true);
    this.error.set(null);
    this.api.reverse(this.data.payment.id, this.form.controls.reason.value.trim()).subscribe({
      next: (result) => this.ref.close(result),
      error: (err: unknown) => {
        this.error.set(messageFrom(err));
        this.saving.set(false);
      },
    });
  }
}
