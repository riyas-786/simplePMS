import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, ValidatorFn, Validators } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';
import { messageFrom } from '../../core/errors';
import { currencyFormatter } from '../../core/format';
import { Invoice } from '../../core/models';
import {
  InvoiceLineForm,
  LINE_TYPES,
  LeaseOption,
  blankLine,
  formFromInvoice,
  isBelowPaid,
  lineTotal,
  payloadFromForm,
} from './invoice-form';
import { InvoicesService } from './invoices.service';

export interface InvoiceDialogData {
  invoice: Invoice | null; // null = a new charge
  currency: string;
  defaultLease: string; // from the lease filter that was active on the list
}

const periodEndNotBeforeStart: ValidatorFn = (control) => {
  const start = control.parent?.get('periodStart')?.value as string | undefined;
  const end = control.value as string;
  return start && end && end < start ? { beforeStart: true } : null;
};

@Component({
  selector: 'app-invoice-dialog',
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
  templateUrl: './invoice-dialog.html',
  styleUrl: './invoice-dialog.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class InvoiceDialog {
  private readonly api = inject(InvoicesService);
  private readonly ref = inject<MatDialogRef<InvoiceDialog, Invoice>>(MatDialogRef);
  private readonly fb = inject(NonNullableFormBuilder);
  protected readonly data = inject<InvoiceDialogData>(MAT_DIALOG_DATA);

  protected readonly editing = this.data.invoice !== null;
  protected readonly amountPaid = this.data.invoice?.amountPaid ?? 0;
  protected readonly lineTypes = LINE_TYPES;
  protected readonly money = currencyFormatter(this.data.currency, { maxDecimals: 2 });

  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly loadingLeases = signal(false);
  protected readonly leases = signal<LeaseOption[]>([]);
  protected readonly total = signal(0);
  // An invoice that already has payments cannot be edited down below what was paid.
  protected readonly belowPaid = computed(() => this.editing && isBelowPaid(this.total(), this.amountPaid));

  private newLine(line: InvoiceLineForm = blankLine()) {
    return this.fb.group({
      description: [line.description, [Validators.required, Validators.maxLength(200)]],
      type: [line.type],
      amount: [line.amount, [Validators.required, Validators.min(0.01)]],
    });
  }

  protected readonly form = this.fb.group({
    lease: ['', Validators.required],
    dueDate: ['', Validators.required],
    periodStart: [''],
    periodEnd: ['', periodEndNotBeforeStart],
    notes: ['', Validators.maxLength(1000)],
    lines: this.fb.array([this.newLine()]),
  });
  protected readonly lines = this.form.controls.lines;

  constructor() {
    const initial = formFromInvoice(this.data.invoice, { lease: this.data.defaultLease });
    this.form.patchValue({
      lease: initial.lease,
      dueDate: initial.dueDate,
      periodStart: initial.periodStart,
      periodEnd: initial.periodEnd,
      notes: initial.notes,
    });
    this.lines.clear();
    for (const line of initial.lines) this.lines.push(this.newLine(line));

    // The total follows the lines as they are typed.
    this.total.set(lineTotal(this.lines.getRawValue()));
    this.lines.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe(() => this.total.set(lineTotal(this.lines.getRawValue())));
    this.form.controls.periodStart.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe(() => this.form.controls.periodEnd.updateValueAndValidity());

    if (this.editing) {
      // The lease and the period cannot change once an invoice exists.
      this.form.controls.lease.disable();
      this.form.controls.periodStart.disable();
      this.form.controls.periodEnd.disable();
    } else {
      this.loadingLeases.set(true);
      this.api
        .leaseOptions()
        .pipe(takeUntilDestroyed())
        .subscribe({
          next: (leases) => {
            this.leases.set(leases);
            this.loadingLeases.set(false);
          },
          error: (err: unknown) => {
            this.error.set(`The list of leases could not be loaded: ${messageFrom(err)}`);
            this.loadingLeases.set(false);
          },
        });
    }
  }

  protected addLine(): void {
    this.lines.push(this.newLine());
  }

  protected removeLine(index: number): void {
    if (this.lines.length > 1) this.lines.removeAt(index);
  }

  protected save(): void {
    if (this.saving() || this.belowPaid()) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    const v = this.form.getRawValue();
    const payload = payloadFromForm(
      { lease: v.lease, dueDate: v.dueDate, periodStart: v.periodStart, periodEnd: v.periodEnd, notes: v.notes, lines: v.lines },
      this.editing ? 'edit' : 'create',
    );
    this.saving.set(true);
    this.error.set(null);
    const call = this.data.invoice ? this.api.update(this.data.invoice.id, payload) : this.api.createCharge(payload);
    call.subscribe({
      next: (saved) => this.ref.close(saved),
      error: (err: unknown) => {
        this.error.set(messageFrom(err));
        this.saving.set(false);
      },
    });
  }
}
