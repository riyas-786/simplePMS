import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, ValidatorFn, Validators } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';
import { todayIso } from '../../core/dates';
import { messageFrom } from '../../core/errors';
import { currencyFormatter, formatDate } from '../../core/format';
import { PAYMENT_METHODS } from '../../core/labels';
import { Invoice, PaymentMethod, PaymentResult } from '../../core/models';
import {
  UnpaidInvoiceOption,
  groupInvoiceOptions,
  hasAtMostTwoDecimals,
  invoiceOptionText,
  isOverBalance,
  optionFromInvoice,
  payloadFromForm,
  referenceLabel,
} from './payment-form';
import { PaymentsService } from './payments.service';

export interface PaymentDialogData {
  invoice: Invoice | null; // null = the person picks the invoice
  currency: string;
}

@Component({
  selector: 'app-payment-dialog',
  imports: [
    ReactiveFormsModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatButtonModule,
    MatIconModule,
    MatProgressSpinnerModule,
  ],
  templateUrl: './payment-dialog.html',
  styleUrl: './payment-dialog.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PaymentDialog {
  private readonly api = inject(PaymentsService);
  private readonly ref = inject<MatDialogRef<PaymentDialog, PaymentResult>>(MatDialogRef);
  private readonly fb = inject(NonNullableFormBuilder);
  protected readonly data = inject<PaymentDialogData>(MAT_DIALOG_DATA);

  protected readonly fixed = this.data.invoice;
  protected readonly money = currencyFormatter(this.data.currency, { maxDecimals: 2 });
  protected readonly formatDate = formatDate;
  protected readonly methods = PAYMENT_METHODS;
  protected readonly today = todayIso();
  protected readonly optionText = (o: UnpaidInvoiceOption): string => invoiceOptionText(o, this.money);

  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly loadingInvoices = signal(false);
  private readonly options = signal<UnpaidInvoiceOption[]>([]);
  protected readonly groups = computed(() => groupInvoiceOptions(this.options()));

  // The invoice being paid: the one given, or the one picked.
  protected readonly chosen = signal<UnpaidInvoiceOption | null>(this.fixed ? optionFromInvoice(this.fixed) : null);
  protected readonly balance = computed(() => this.chosen()?.balance ?? null);

  private readonly twoDecimals: ValidatorFn = (control) =>
    typeof control.value === 'number' && !hasAtMostTwoDecimals(control.value) ? { decimals: true } : null;
  private readonly withinBalance: ValidatorFn = (control) => {
    const balance = this.balance();
    return balance !== null && typeof control.value === 'number' && isOverBalance(control.value, balance)
      ? { overBalance: true }
      : null;
  };
  private readonly notFuture: ValidatorFn = (control) =>
    control.value && (control.value as string) > todayIso() ? { future: true } : null;

  protected readonly form = this.fb.group({
    invoice: [this.fixed ? this.fixed.id : '', Validators.required],
    amount: [null as number | null, [Validators.required, Validators.min(0.01), this.twoDecimals, this.withinBalance]],
    method: ['cash' as PaymentMethod],
    paidAt: [todayIso(), [Validators.required, this.notFuture]],
    reference: ['', Validators.maxLength(100)],
    notes: ['', Validators.maxLength(500)],
  });

  protected readonly method = toSignal(this.form.controls.method.valueChanges, {
    initialValue: this.form.controls.method.value,
  });
  protected readonly referenceText = computed(() => referenceLabel(this.method()));

  constructor() {
    if (this.fixed) {
      // Paying a known invoice starts with its full balance.
      this.form.controls.amount.setValue(this.fixed.balance);
      this.form.controls.invoice.disable();
    } else {
      this.loadingInvoices.set(true);
      this.api
        .unpaidInvoices()
        .pipe(takeUntilDestroyed())
        .subscribe({
          next: (options) => {
            this.options.set(options);
            this.loadingInvoices.set(false);
          },
          error: (err: unknown) => {
            this.error.set(`The list of unpaid invoices could not be loaded: ${messageFrom(err)}`);
            this.loadingInvoices.set(false);
          },
        });
    }
  }

  protected onInvoicePicked(id: string): void {
    const option = this.options().find((o) => o.id === id) ?? null;
    this.chosen.set(option);
    if (option) this.form.controls.amount.setValue(option.balance);
    this.form.controls.amount.updateValueAndValidity();
  }

  protected payInFull(): void {
    const balance = this.balance();
    if (balance !== null) this.form.controls.amount.setValue(balance);
  }

  protected save(): void {
    if (this.saving()) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.saving.set(true);
    this.error.set(null);
    this.api.record(payloadFromForm(this.form.getRawValue())).subscribe({
      next: (result) => this.ref.close(result),
      error: (err: unknown) => {
        this.error.set(messageFrom(err));
        this.saving.set(false);
      },
    });
  }
}
