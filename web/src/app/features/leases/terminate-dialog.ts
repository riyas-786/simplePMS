import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, ValidatorFn, Validators } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { messageFrom } from '../../core/errors';
import { Lease } from '../../core/models';
import { terminatePayload } from './lease-form';
import { LeasesService } from './leases.service';

export interface TerminateDialogData {
  lease: Lease;
}

@Component({
  selector: 'app-terminate-dialog',
  imports: [
    ReactiveFormsModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    MatButtonModule,
    MatIconModule,
    MatProgressSpinnerModule,
  ],
  templateUrl: './terminate-dialog.html',
  styleUrl: './terminate-dialog.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TerminateDialog {
  private readonly api = inject(LeasesService);
  private readonly ref = inject<MatDialogRef<TerminateDialog, Lease>>(MatDialogRef);
  protected readonly data = inject<TerminateDialogData>(MAT_DIALOG_DATA);

  protected readonly startDate = this.data.lease.startDate.slice(0, 10);
  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);

  private readonly notBeforeStart: ValidatorFn = (control) =>
    control.value && (control.value as string) < this.startDate ? { beforeStart: true } : null;

  protected readonly form = inject(NonNullableFormBuilder).group({
    terminationDate: [new Date().toISOString().slice(0, 10), [Validators.required, this.notBeforeStart]],
    reason: ['', Validators.maxLength(500)],
  });

  protected save(): void {
    if (this.saving()) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.saving.set(true);
    this.error.set(null);
    this.api.terminate(this.data.lease.id, terminatePayload(this.form.getRawValue())).subscribe({
      next: (ended) => this.ref.close(ended),
      error: (err: unknown) => {
        this.error.set(messageFrom(err));
        this.saving.set(false);
      },
    });
  }
}
