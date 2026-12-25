import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, ValidatorFn, Validators } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { formatDate } from '../../core/format';
import { messageFrom } from '../../core/errors';
import { Lease } from '../../core/models';
import { perText } from '../../core/rent';
import { addYearMinusDay, dayAfter, isEndAfterStart, renewPayload } from './lease-form';
import { LeasesService } from './leases.service';

export interface RenewDialogData {
  lease: Lease;
  currency: string;
}

@Component({
  selector: 'app-renew-dialog',
  imports: [
    ReactiveFormsModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    MatButtonModule,
    MatIconModule,
    MatProgressSpinnerModule,
  ],
  templateUrl: './renew-dialog.html',
  styleUrl: './renew-dialog.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RenewDialog {
  private readonly api = inject(LeasesService);
  private readonly ref = inject<MatDialogRef<RenewDialog, Lease>>(MatDialogRef);
  protected readonly data = inject<RenewDialogData>(MAT_DIALOG_DATA);

  private readonly currentEnd = this.data.lease.endDate.slice(0, 10);
  protected readonly currentEndText = formatDate(this.data.lease.endDate);
  protected readonly perText = perText;
  protected readonly minDate = dayAfter(this.currentEnd);
  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);

  private readonly laterThanCurrent: ValidatorFn = (control) =>
    control.value && !isEndAfterStart(this.currentEnd, control.value as string) ? { notLater: true } : null;

  protected readonly form = inject(NonNullableFormBuilder).group({
    newEndDate: ['', [Validators.required, this.laterThanCurrent]],
    newRentAmount: [this.data.lease.rentAmount as number | null, Validators.min(0)],
  });

  // The usual renewal: the same length again, starting the day after the lease ends.
  protected extendOneYear(): void {
    this.form.controls.newEndDate.setValue(addYearMinusDay(this.minDate));
    this.form.controls.newEndDate.markAsDirty();
  }

  protected save(): void {
    if (this.saving()) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.saving.set(true);
    this.error.set(null);
    this.api.renew(this.data.lease.id, renewPayload(this.form.getRawValue(), this.data.lease.rentAmount)).subscribe({
      next: (renewed) => this.ref.close(renewed),
      error: (err: unknown) => {
        this.error.set(messageFrom(err));
        this.saving.set(false);
      },
    });
  }
}
