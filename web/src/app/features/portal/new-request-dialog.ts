import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';
import { messageFrom } from '../../core/errors';
import { Lease, MaintenanceCategory, MaintenancePriority, MaintenanceRequest } from '../../core/models';
import { ACCEPT, planUploads } from '../../shared/attachments/attachments-form';
import { AttachmentsService } from '../../shared/attachments/attachments.service';
import { CATEGORIES, PRIORITIES } from '../maintenance/maintenance-form';
import { MaintenanceService } from '../maintenance/maintenance.service';
import { homeName, needsUnitChoice, requestPayload } from './portal-form';

export interface NewRequestDialogData {
  leases: Lease[]; // the tenant's active leases
}

@Component({
  selector: 'app-new-request-dialog',
  imports: [
    ReactiveFormsModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatCheckboxModule,
    MatButtonModule,
    MatIconModule,
    MatProgressSpinnerModule,
  ],
  template: `
    <h2 mat-dialog-title>Report a problem</h2>
    <form [formGroup]="form" (ngSubmit)="save()" novalidate>
      <mat-dialog-content>
        @if (error(); as message) {
          <div class="alert" role="alert">
            <mat-icon>error</mat-icon>
            <span>{{ message }}</span>
          </div>
        }

        @if (chooseHome) {
          <mat-form-field appearance="outline">
            <mat-label>Which home is it in?</mat-label>
            <mat-select formControlName="unit">
              @for (l of data.leases; track l.id) {
                <mat-option [value]="l.unit.id">{{ homeName(l) }}</mat-option>
              }
            </mat-select>
            @if (form.controls.unit.invalid) {
              <mat-error>Choose the home</mat-error>
            }
          </mat-form-field>
        }

        <mat-form-field appearance="outline">
          <mat-label>What is wrong?</mat-label>
          <input matInput formControlName="title" maxlength="150" autocomplete="off" placeholder="For example: Kitchen tap is leaking" />
          @if (form.controls.title.invalid) {
            <mat-error>Give it a short title (at least 3 letters)</mat-error>
          }
        </mat-form-field>

        <mat-form-field appearance="outline">
          <mat-label>Tell us more</mat-label>
          <textarea matInput formControlName="description" rows="3" maxlength="4000"></textarea>
          @if (form.controls.description.invalid) {
            <mat-error>Describe the problem so we can fix it</mat-error>
          }
        </mat-form-field>

        <div class="grid">
          <mat-form-field appearance="outline">
            <mat-label>Kind of problem</mat-label>
            <mat-select formControlName="category">
              @for (c of categories; track c.value) {
                <mat-option [value]="c.value">{{ c.label }}</mat-option>
              }
            </mat-select>
          </mat-form-field>

          <mat-form-field appearance="outline">
            <mat-label>How urgent is it?</mat-label>
            <mat-select formControlName="priority">
              @for (p of priorities; track p.value) {
                <mat-option [value]="p.value">{{ p.label }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
        </div>

        <mat-checkbox formControlName="permissionToEnter" class="check">
          You may come in when I am not home
        </mat-checkbox>

        <mat-form-field appearance="outline">
          <mat-label>How to get in (optional)</mat-label>
          <input matInput formControlName="accessNotes" maxlength="500" autocomplete="off" placeholder="For example: key is with the guard" />
        </mat-form-field>

        <div class="photos">
          <label class="pick">
            <input type="file" multiple [accept]="accept" (change)="pick($event)" [disabled]="saving()" />
            <span class="mdc-button mat-mdc-button mat-mdc-outlined-button">
              <mat-icon>add_photo_alternate</mat-icon>
              Add photos (optional)
            </span>
          </label>
          @for (f of photos(); track $index) {
            <div class="chosen">
              <mat-icon>image</mat-icon>
              <span>{{ f.name }}</span>
              <button mat-icon-button type="button" (click)="unpick($index)" [disabled]="saving()" [attr.aria-label]="'Remove ' + f.name">
                <mat-icon>close</mat-icon>
              </button>
            </div>
          }
          @for (problem of photoProblems(); track $index) {
            <p class="problem">{{ problem }}</p>
          }
        </div>
      </mat-dialog-content>

      <mat-dialog-actions align="end">
        <button mat-button type="button" mat-dialog-close [disabled]="saving()">Cancel</button>
        <button mat-flat-button type="submit" [disabled]="saving()">
          @if (saving()) {
            <mat-spinner diameter="20" />
          } @else {
            Send request
          }
        </button>
      </mat-dialog-actions>
    </form>
  `,
  styleUrl: './dialog.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NewRequestDialog {
  private readonly api = inject(MaintenanceService);
  private readonly files = inject(AttachmentsService);
  private readonly snack = inject(MatSnackBar);
  private readonly ref = inject<MatDialogRef<NewRequestDialog, MaintenanceRequest>>(MatDialogRef);
  protected readonly data = inject<NewRequestDialogData>(MAT_DIALOG_DATA);
  protected readonly categories = CATEGORIES;
  protected readonly priorities = PRIORITIES;
  protected readonly homeName = homeName;
  protected readonly chooseHome = needsUnitChoice(this.data.leases.length);

  protected readonly accept = ACCEPT;
  protected readonly photos = signal<File[]>([]);
  protected readonly photoProblems = signal<string[]>([]);

  protected pick(event: Event): void {
    const input = event.target as HTMLInputElement;
    const chosen = Array.from(input.files ?? []);
    input.value = '';
    const plan = planUploads(chosen, this.photos().length, 20);
    this.photoProblems.set(plan.problems);
    this.photos.update((list) => [...list, ...plan.accepted]);
  }

  protected unpick(index: number): void {
    this.photos.update((list) => list.filter((_, i) => i !== index));
  }

  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly form = inject(NonNullableFormBuilder).group({
    unit: ['', this.chooseHome ? [Validators.required] : []],
    title: ['', [Validators.required, Validators.minLength(3), Validators.maxLength(150)]],
    description: ['', [Validators.required, Validators.maxLength(4000)]],
    category: ['other' as MaintenanceCategory],
    priority: ['medium' as MaintenancePriority],
    permissionToEnter: [false],
    accessNotes: ['', Validators.maxLength(500)],
  });

  protected save(): void {
    if (this.saving()) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.saving.set(true);
    this.error.set(null);
    this.api.create(requestPayload(this.form.getRawValue())).subscribe({
      next: async (result) => {
        const photos = this.photos();
        if (photos.length > 0) {
          // The request exists now; a photo that fails must not undo it.
          const { problems } = await this.files.uploadAll(photos, 'maintenance', result.id);
          if (problems.length > 0) {
            this.snack.open(`Your request was sent, but some photos were not: ${problems.join(' ')} Open the request to add them again.`, 'OK', { duration: 12000 });
          }
        }
        this.ref.close(result);
      },
      error: (err: unknown) => {
        this.error.set(messageFrom(err));
        this.saving.set(false);
      },
    });
  }
}
