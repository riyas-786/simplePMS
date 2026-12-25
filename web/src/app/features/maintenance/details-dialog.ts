import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { Observable, filter } from 'rxjs';
import { messageFrom } from '../../core/errors';
import { currencyFormatter, formatDate, formatWhen } from '../../core/format';
import { Attachments } from '../../shared/attachments/attachments';
import { MaintenanceRequest, Role } from '../../core/models';
import {
  canAssign,
  canChangeStatus,
  canCharge,
  canComment,
  canEdit,
  categoryLabel,
  priorityLabel,
  statusLabel,
} from './maintenance-form';
import { openAssign, openCharge, openRequestForm, openStatus } from './maintenance-actions';
import { MaintenanceService } from './maintenance.service';

export interface DetailsDialogData {
  request: MaintenanceRequest; // the list row: shown at once, the full record arrives a moment later
  role: Role | null;
  currency: string;
}

@Component({
  selector: 'app-maintenance-details-dialog',
  imports: [
    ReactiveFormsModule,
    MatDialogModule,
    MatButtonModule,
    MatCheckboxModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressBarModule,
    MatProgressSpinnerModule,
    Attachments,
  ],
  templateUrl: './details-dialog.html',
  styleUrl: './details-dialog.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MaintenanceDetailsDialog {
  private readonly api = inject(MaintenanceService);
  private readonly dialog = inject(MatDialog);
  protected readonly data = inject<DetailsDialogData>(MAT_DIALOG_DATA);
  protected readonly money = currencyFormatter(this.data.currency, { maxDecimals: 2 });
  protected readonly formatDate = formatDate;
  protected readonly formatWhen = formatWhen;
  protected readonly categoryLabel = categoryLabel;
  protected readonly priorityLabel = priorityLabel;
  protected readonly statusLabel = statusLabel;

  private readonly detail = signal<MaintenanceRequest | null>(null);
  protected readonly shown = computed(() => this.detail() ?? this.data.request);
  protected readonly loaded = computed(() => this.detail() !== null);
  protected readonly error = signal<string | null>(null);
  protected readonly notice = signal<string | null>(null);

  protected readonly canEdit = computed(() => canEdit(this.data.role, this.shown().status));
  protected readonly canAssign = computed(() => canAssign(this.data.role, this.shown().status));
  protected readonly canChangeStatus = computed(() => canChangeStatus(this.data.role, this.shown().status));
  protected readonly canCharge = computed(() => canCharge(this.data.role, this.shown()));
  protected readonly canComment = canComment(this.data.role);

  protected readonly commenting = signal(false);
  protected readonly commentError = signal<string | null>(null);
  protected readonly commentForm = inject(NonNullableFormBuilder).group({
    message: ['', [Validators.required, Validators.maxLength(2000)]],
    internal: [false],
  });

  constructor() {
    this.api
      .get(this.data.request.id)
      .pipe(takeUntilDestroyed())
      .subscribe({
        next: (full) => this.detail.set(full),
        error: (err: unknown) => this.error.set(messageFrom(err)),
      });
  }

  private apply(result$: Observable<MaintenanceRequest | undefined>, message: string): void {
    result$.pipe(filter((r): r is MaintenanceRequest => !!r)).subscribe((r) => {
      this.detail.set(r);
      this.notice.set(message);
    });
  }

  protected edit(): void {
    this.apply(openRequestForm(this.dialog, this.shown(), this.data.role, this.data.currency), 'Saved.');
  }

  protected assign(): void {
    this.apply(openAssign(this.dialog, this.shown()), 'Assigned.');
  }

  protected changeStatus(): void {
    this.apply(openStatus(this.dialog, this.shown(), this.data.role, this.data.currency), 'Status updated.');
  }

  protected charge(): void {
    this.apply(openCharge(this.dialog, this.shown(), this.data.currency), 'Invoice created for the tenant.');
  }

  protected addComment(): void {
    if (this.commenting()) return;
    if (this.commentForm.invalid) {
      this.commentForm.markAllAsTouched();
      return;
    }
    const { message, internal } = this.commentForm.getRawValue();
    this.commenting.set(true);
    this.commentError.set(null);
    this.api.comment(this.shown().id, message.trim(), internal).subscribe({
      next: (r) => {
        this.detail.set(r);
        this.commentForm.reset({ message: '', internal });
        this.commenting.set(false);
      },
      error: (err: unknown) => {
        this.commentError.set(messageFrom(err));
        this.commenting.set(false);
      },
    });
  }
}
