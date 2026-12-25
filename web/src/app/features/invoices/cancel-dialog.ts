import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { messageFrom } from '../../core/errors';
import { Invoice } from '../../core/models';
import { InvoicesService } from './invoices.service';

export interface CancelDialogData {
  invoice: Invoice;
}

@Component({
  selector: 'app-cancel-invoice-dialog',
  imports: [
    ReactiveFormsModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    MatButtonModule,
    MatIconModule,
    MatProgressSpinnerModule,
  ],
  templateUrl: './cancel-dialog.html',
  styleUrl: './cancel-dialog.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CancelInvoiceDialog {
  private readonly api = inject(InvoicesService);
  private readonly ref = inject<MatDialogRef<CancelInvoiceDialog, Invoice>>(MatDialogRef);
  protected readonly data = inject<CancelDialogData>(MAT_DIALOG_DATA);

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
    this.api.cancel(this.data.invoice.id, this.form.controls.reason.value.trim()).subscribe({
      next: (cancelled) => this.ref.close(cancelled),
      error: (err: unknown) => {
        this.error.set(messageFrom(err));
        this.saving.set(false);
      },
    });
  }
}
