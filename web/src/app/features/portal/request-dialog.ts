import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { filter } from 'rxjs';
import { messageFrom } from '../../core/errors';
import { formatDate, formatWhen } from '../../core/format';
import { MaintenanceRequest } from '../../core/models';
import { Attachments } from '../../shared/attachments/attachments';
import { confirm } from '../../shared/confirm-dialog';
import { categoryLabel } from '../maintenance/maintenance-form';
import { MaintenanceService } from '../maintenance/maintenance.service';
import { canComment, canReopen, canWithdraw, requestStatusLabel } from './portal-form';

export interface PortalRequestDialogData {
  request: MaintenanceRequest; // the list row, shown at once; the full record arrives a moment later
}

// A tenant's view of one repair request: progress, conversation, and the few things they may do.
@Component({
  selector: 'app-portal-request-dialog',
  imports: [
    ReactiveFormsModule,
    MatDialogModule,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressBarModule,
    MatProgressSpinnerModule,
    Attachments,
  ],
  template: `
    <h2 mat-dialog-title>{{ shown().title }}</h2>
    <mat-dialog-content>
      <div class="badges">
        <span class="badge s-{{ shown().status }}">{{ statusLabel(shown().status) }}</span>
        <span class="badge plain">{{ categoryLabel(shown().category) }}</span>
        <span class="muted">{{ shown().requestNumber }}</span>
      </div>

      @if (notice(); as text) {
        <div class="notice" role="status"><mat-icon>check_circle</mat-icon> {{ text }}</div>
      }
      @if (actionError(); as message) {
        <div class="alert" role="alert">
          <mat-icon>error</mat-icon>
          <span>{{ message }}</span>
        </div>
      }

      @if (shown().status === 'resolved') {
        <div class="note">
          <mat-icon>info</mat-icon>
          <span>This was marked as fixed. If the problem is still there, press "It is not fixed".</span>
        </div>
      }

      <p class="description">{{ shown().description }}</p>

      <dl class="facts">
        <div>
          <dt>Where</dt>
          <dd>{{ shown().property.name }}{{ shown().unit ? ' · unit ' + shown().unit?.unitNumber : '' }}</dd>
        </div>
        <div>
          <dt>Handled by</dt>
          <dd>
            @if (shown().assignedTo; as a) {
              {{ a.name }}
            } @else {
              <span class="muted">Not assigned yet</span>
            }
          </dd>
        </div>
        @if (shown().scheduledFor) {
          <div><dt>Planned for</dt><dd>{{ formatDate(shown().scheduledFor) }}</dd></div>
        }
        <div><dt>Sent</dt><dd>{{ formatWhen(shown().createdAt) }}</dd></div>
      </dl>

      @if (error(); as message) {
        <p class="problem">More details could not be loaded: {{ message }}</p>
      } @else if (!loaded()) {
        <mat-progress-bar mode="indeterminate" />
      } @else {
        <h3>Messages</h3>
        @if ((shown().comments ?? []).length === 0) {
          <p class="muted">No messages yet.</p>
        } @else {
          <ul class="comments">
            @for (c of shown().comments; track $index) {
              <li>
                <div class="who">
                  <strong>{{ c.author?.name ?? 'Someone' }}</strong>
                  <span class="muted">{{ formatWhen(c.createdAt) }}</span>
                </div>
                <div class="wrap">{{ c.message }}</div>
              </li>
            }
          </ul>
        }

        @if (commentsAllowed()) {
          <form [formGroup]="commentForm" (ngSubmit)="addComment()" class="comment-form" novalidate>
            @if (commentError(); as message) {
              <p class="problem">{{ message }}</p>
            }
            <mat-form-field appearance="outline" subscriptSizing="dynamic">
              <mat-label>Write a message</mat-label>
              <textarea matInput formControlName="message" rows="2" maxlength="2000"></textarea>
            </mat-form-field>
            <div class="comment-actions">
              <button mat-stroked-button type="submit" [disabled]="commenting()">
                @if (commenting()) {
                  <mat-spinner diameter="18" />
                } @else {
                  Send
                }
              </button>
            </div>
          </form>
        }

        <app-attachments ownerType="maintenance" [owner]="shown().id" title="Photos" emptyText="No photos yet. A picture helps us fix it faster." />

        <h3>Progress</h3>
        <ul class="history">
          @for (h of shown().statusHistory ?? []; track $index) {
            <li>
              <strong>{{ statusLabel(h.status) }}</strong>
              <span class="muted"> · {{ formatWhen(h.changedAt) }}</span>
            </li>
          }
        </ul>
      }
    </mat-dialog-content>

    <mat-dialog-actions>
      <div class="actions">
        @if (withdrawable()) {
          <button mat-stroked-button type="button" (click)="withdraw()" [disabled]="busy()">
            <mat-icon>cancel</mat-icon>
            Withdraw request
          </button>
        }
        @if (reopenable()) {
          <button mat-stroked-button type="button" (click)="reopen()" [disabled]="busy()">
            <mat-icon>replay</mat-icon>
            It is not fixed
          </button>
        }
      </div>
      <button mat-flat-button type="button" mat-dialog-close>Close</button>
    </mat-dialog-actions>
  `,
  styleUrl: '../maintenance/details-dialog.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PortalRequestDialog {
  private readonly api = inject(MaintenanceService);
  private readonly dialog = inject(MatDialog);
  protected readonly data = inject<PortalRequestDialogData>(MAT_DIALOG_DATA);
  protected readonly formatDate = formatDate;
  protected readonly formatWhen = formatWhen;
  protected readonly statusLabel = requestStatusLabel;
  protected readonly categoryLabel = categoryLabel;

  private readonly detail = signal<MaintenanceRequest | null>(null);
  protected readonly shown = computed(() => this.detail() ?? this.data.request);
  protected readonly loaded = computed(() => this.detail() !== null);
  protected readonly error = signal<string | null>(null);
  protected readonly notice = signal<string | null>(null);
  protected readonly actionError = signal<string | null>(null);
  protected readonly busy = signal(false);

  protected readonly withdrawable = computed(() => canWithdraw(this.shown().status));
  protected readonly reopenable = computed(() => canReopen(this.shown().status));
  protected readonly commentsAllowed = computed(() => canComment(this.shown().status));

  protected readonly commenting = signal(false);
  protected readonly commentError = signal<string | null>(null);
  protected readonly commentForm = inject(NonNullableFormBuilder).group({
    message: ['', [Validators.required, Validators.maxLength(2000)]],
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

  private move(status: 'cancelled' | 'open', done: string): void {
    this.busy.set(true);
    this.actionError.set(null);
    this.api.setStatus(this.shown().id, { status }).subscribe({
      next: (r) => {
        this.detail.set(r);
        this.notice.set(done);
        this.busy.set(false);
      },
      error: (err: unknown) => {
        this.actionError.set(messageFrom(err));
        this.busy.set(false);
      },
    });
  }

  protected withdraw(): void {
    confirm(this.dialog, {
      title: 'Withdraw this request?',
      message: 'We will stop working on it. You can always send a new request later.',
      confirmLabel: 'Withdraw',
      danger: true,
    })
      .pipe(filter(Boolean), takeUntilDestroyed())
      .subscribe(() => this.move('cancelled', 'Your request was withdrawn.'));
  }

  protected reopen(): void {
    this.move('open', 'Thank you. We have reopened your request.');
  }

  protected addComment(): void {
    if (this.commenting()) return;
    if (this.commentForm.invalid) {
      this.commentForm.markAllAsTouched();
      return;
    }
    this.commenting.set(true);
    this.commentError.set(null);
    this.api.comment(this.shown().id, this.commentForm.controls.message.value.trim(), false).subscribe({
      next: (r) => {
        this.detail.set(r);
        this.commentForm.reset({ message: '' });
        this.commenting.set(false);
      },
      error: (err: unknown) => {
        this.commentError.set(messageFrom(err));
        this.commenting.set(false);
      },
    });
  }
}
