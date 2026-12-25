import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, ValidatorFn, Validators } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';
import { messageFrom } from '../../core/errors';
import { MaintenanceRequest, MaintenanceStatus, Role } from '../../core/models';
import { hasAtMostTwoDecimals, moveLabel, nextStatuses, statusLabel, statusPayload } from './maintenance-form';
import { MaintenanceService } from './maintenance.service';

export interface StatusDialogData {
  request: MaintenanceRequest;
  role: Role | null;
  currency: string;
}

@Component({
  selector: 'app-status-dialog',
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
  template: `
    <h2 mat-dialog-title>Change status of {{ data.request.requestNumber }}</h2>
    <form [formGroup]="form" (ngSubmit)="save()" novalidate>
      <mat-dialog-content>
        <p class="muted">Now: <strong>{{ statusLabel(data.request.status) }}</strong> · {{ data.request.title }}</p>

        @if (error(); as message) {
          <div class="alert" role="alert">
            <mat-icon>error</mat-icon>
            <span>{{ message }}</span>
          </div>
        }

        <mat-form-field appearance="outline">
          <mat-label>What happens next</mat-label>
          <mat-select formControlName="status">
            @for (o of options; track o.value) {
              <mat-option [value]="o.value">{{ o.label }}</mat-option>
            }
          </mat-select>
        </mat-form-field>

        @if (resolving()) {
          <mat-form-field appearance="outline">
            <mat-label>What it cost ({{ data.currency }}, optional)</mat-label>
            <input matInput type="number" formControlName="actualCost" min="0" step="0.01" inputmode="decimal" />
            @if (form.controls.actualCost.invalid) {
              <mat-error>Use an amount of 0 or more, with at most 2 decimals</mat-error>
            }
          </mat-form-field>

          <mat-form-field appearance="outline">
            <mat-label>How it was fixed (optional)</mat-label>
            <textarea matInput formControlName="resolutionNotes" rows="2" maxlength="2000"></textarea>
          </mat-form-field>
        }

        <mat-form-field appearance="outline">
          <mat-label>Note (optional)</mat-label>
          <textarea matInput formControlName="note" rows="2" maxlength="1000"></textarea>
        </mat-form-field>
      </mat-dialog-content>

      <mat-dialog-actions align="end">
        <button mat-button type="button" mat-dialog-close [disabled]="saving()">Cancel</button>
        <button mat-flat-button type="submit" [disabled]="saving()">
          @if (saving()) {
            <mat-spinner diameter="20" />
          } @else {
            Save
          }
        </button>
      </mat-dialog-actions>
    </form>
  `,
  styleUrl: './dialog.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StatusDialog {
  private readonly api = inject(MaintenanceService);
  private readonly ref = inject<MatDialogRef<StatusDialog, MaintenanceRequest>>(MatDialogRef);
  protected readonly data = inject<StatusDialogData>(MAT_DIALOG_DATA);
  protected readonly statusLabel = statusLabel;

  protected readonly options: { value: MaintenanceStatus; label: string }[] = nextStatuses(
    this.data.role,
    this.data.request.status,
  ).map((value) => ({ value, label: moveLabel(this.data.request.status, value) }));

  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);

  private readonly twoDecimals: ValidatorFn = (c) =>
    typeof c.value === 'number' && !hasAtMostTwoDecimals(c.value) ? { decimals: true } : null;

  protected readonly form = inject(NonNullableFormBuilder).group({
    status: [this.options[0]?.value ?? this.data.request.status, Validators.required],
    note: ['', Validators.maxLength(1000)],
    actualCost: [this.data.request.actualCost ?? (null as number | null), [Validators.min(0), this.twoDecimals]],
    resolutionNotes: [this.data.request.resolutionNotes ?? '', Validators.maxLength(2000)],
  });

  private readonly chosen = toSignal(this.form.controls.status.valueChanges, { initialValue: this.form.controls.status.value });
  protected readonly resolving = computed(() => this.chosen() === 'resolved');

  protected save(): void {
    if (this.saving()) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.saving.set(true);
    this.error.set(null);
    this.api.setStatus(this.data.request.id, statusPayload(this.form.getRawValue())).subscribe({
      next: (result) => this.ref.close(result),
      error: (err: unknown) => {
        this.error.set(messageFrom(err));
        this.saving.set(false);
      },
    });
  }
}
