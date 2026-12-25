import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';
import { messageFrom } from '../../core/errors';
import { Assignee, MaintenanceRequest } from '../../core/models';
import { MaintenanceService } from './maintenance.service';

export interface AssignDialogData {
  request: MaintenanceRequest;
}

@Component({
  selector: 'app-assign-dialog',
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
    <h2 mat-dialog-title>Assign {{ data.request.requestNumber }}</h2>
    <form [formGroup]="form" (ngSubmit)="save()" novalidate>
      <mat-dialog-content>
        <p class="muted">{{ data.request.title }}</p>

        @if (error(); as message) {
          <div class="alert" role="alert">
            <mat-icon>error</mat-icon>
            <span>{{ message }}</span>
          </div>
        }

        <mat-form-field appearance="outline">
          <mat-label>Who will do the work</mat-label>
          <mat-select formControlName="assignedTo">
            @for (a of assignees(); track a.id) {
              <mat-option [value]="a.id">{{ a.name }}</mat-option>
            }
          </mat-select>
          @if (form.controls.assignedTo.invalid) {
            <mat-error>Choose someone</mat-error>
          } @else if (!loading() && assignees().length === 0) {
            <mat-hint>There is nobody with the maintenance role yet. An admin can add one under Users.</mat-hint>
          }
        </mat-form-field>

        <mat-form-field appearance="outline">
          <mat-label>Planned for (optional)</mat-label>
          <input matInput type="date" formControlName="scheduledFor" />
        </mat-form-field>

        <mat-form-field appearance="outline">
          <mat-label>Message for them (optional)</mat-label>
          <textarea matInput formControlName="note" rows="2" maxlength="500"></textarea>
        </mat-form-field>
      </mat-dialog-content>

      <mat-dialog-actions align="end">
        <button mat-button type="button" mat-dialog-close [disabled]="saving()">Cancel</button>
        <button mat-flat-button type="submit" [disabled]="saving() || loading()">
          @if (saving()) {
            <mat-spinner diameter="20" />
          } @else {
            Assign
          }
        </button>
      </mat-dialog-actions>
    </form>
  `,
  styleUrl: './dialog.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AssignDialog {
  private readonly api = inject(MaintenanceService);
  private readonly ref = inject<MatDialogRef<AssignDialog, MaintenanceRequest>>(MatDialogRef);
  protected readonly data = inject<AssignDialogData>(MAT_DIALOG_DATA);

  protected readonly saving = signal(false);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);
  protected readonly assignees = signal<Assignee[]>([]);

  protected readonly form = inject(NonNullableFormBuilder).group({
    assignedTo: [this.data.request.assignedTo?.id ?? '', Validators.required],
    scheduledFor: [this.data.request.scheduledFor ? this.data.request.scheduledFor.slice(0, 10) : ''],
    note: ['', Validators.maxLength(500)],
  });

  constructor() {
    this.api
      .assignees()
      .pipe(takeUntilDestroyed())
      .subscribe({
        next: (list) => {
          this.assignees.set(list);
          this.loading.set(false);
        },
        error: (err: unknown) => {
          this.error.set(`The list of people could not be loaded: ${messageFrom(err)}`);
          this.loading.set(false);
        },
      });
  }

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
      .assign(this.data.request.id, {
        assignedTo: v.assignedTo,
        ...(v.scheduledFor ? { scheduledFor: v.scheduledFor } : {}),
        ...(v.note.trim() ? { note: v.note.trim() } : {}),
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
