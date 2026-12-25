import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, ValidatorFn, Validators } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { todayIso } from '../../core/dates';
import { messageFrom } from '../../core/errors';
import { MaintenanceRequest } from '../../core/models';
import { hasAtMostTwoDecimals } from './maintenance-form';
import { MaintenanceService } from './maintenance.service';

export interface ChargeDialogData {
  request: MaintenanceRequest;
  currency: string;
}

// Bills the repair to the tenant as an invoice on their lease.
@Component({
  selector: 'app-charge-dialog',
  imports: [
    ReactiveFormsModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    MatButtonModule,
    MatIconModule,
    MatProgressSpinnerModule,
  ],
  template: `
    <h2 mat-dialog-title>Charge {{ data.request.tenant?.name }}</h2>
    <form [formGroup]="form" (ngSubmit)="save()" novalidate>
      <mat-dialog-content>
        <div class="note">
          <mat-icon>info</mat-icon>
          <span>
            This creates an invoice for the tenant for request {{ data.request.requestNumber }}. It can only be done once
            per request.
          </span>
        </div>

        @if (error(); as message) {
          <div class="alert" role="alert">
            <mat-icon>error</mat-icon>
            <span>{{ message }}</span>
          </div>
        }

        <mat-form-field appearance="outline">
          <mat-label>Amount ({{ data.currency }})</mat-label>
          <input matInput type="number" formControlName="amount" min="0" step="0.01" inputmode="decimal" />
          @if (form.controls.amount.hasError('decimals')) {
            <mat-error>Use at most 2 decimals</mat-error>
          } @else if (form.controls.amount.invalid) {
            <mat-error>Enter the amount to charge</mat-error>
          } @else if (data.request.actualCost) {
            <mat-hint>Filled in from the real cost.</mat-hint>
          }
        </mat-form-field>

        <mat-form-field appearance="outline">
          <mat-label>What to call it on the invoice (optional)</mat-label>
          <input matInput formControlName="description" maxlength="200" autocomplete="off" />
        </mat-form-field>

        <mat-form-field appearance="outline">
          <mat-label>Due date (optional, 14 days from now if empty)</mat-label>
          <input matInput type="date" formControlName="dueDate" [min]="today" />
        </mat-form-field>
      </mat-dialog-content>

      <mat-dialog-actions align="end">
        <button mat-button type="button" mat-dialog-close [disabled]="saving()">Cancel</button>
        <button mat-flat-button type="submit" [disabled]="saving()">
          @if (saving()) {
            <mat-spinner diameter="20" />
          } @else {
            Create invoice
          }
        </button>
      </mat-dialog-actions>
    </form>
  `,
  styleUrl: './dialog.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ChargeDialog {
  private readonly api = inject(MaintenanceService);
  private readonly ref = inject<MatDialogRef<ChargeDialog, MaintenanceRequest>>(MatDialogRef);
  protected readonly data = inject<ChargeDialogData>(MAT_DIALOG_DATA);
  protected readonly today = todayIso();

  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);

  private readonly twoDecimals: ValidatorFn = (c) =>
    typeof c.value === 'number' && !hasAtMostTwoDecimals(c.value) ? { decimals: true } : null;

  protected readonly form = inject(NonNullableFormBuilder).group({
    amount: [this.data.request.actualCost ?? (null as number | null), [Validators.required, Validators.min(0.01), this.twoDecimals]],
    description: ['', Validators.maxLength(200)],
    dueDate: [''],
  });

  protected save(): void {
    if (this.saving()) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const v = this.form.getRawValue();
    this.saving.set(true);
    this.error.set(null);
    this.api
      .chargeTenant(this.data.request.id, {
        amount: Math.round(((v.amount ?? 0) + Number.EPSILON) * 100) / 100,
        ...(v.description.trim() ? { description: v.description.trim() } : {}),
        ...(v.dueDate ? { dueDate: v.dueDate } : {}),
      })
      .subscribe({
        next: (result) => this.ref.close(result),
        error: (err: unknown) => {
          this.error.set(messageFrom(err));
          this.saving.set(false);
        },
      });
  }
}
