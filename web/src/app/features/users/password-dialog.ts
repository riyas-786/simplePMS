import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { messageFrom } from '../../core/errors';
import { User } from '../../core/models';
import { MIN_PASSWORD, generatePassword } from './users-form';
import { UsersService } from './users.service';

export interface PasswordDialogData {
  user: User;
}

// Sets a new password for someone who forgot theirs. Closes with the new password so the list can show it once.
@Component({
  selector: 'app-password-dialog',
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
    <h2 mat-dialog-title>New password for {{ data.user.name }}</h2>
    <form [formGroup]="form" (ngSubmit)="save()" novalidate>
      <mat-dialog-content>
        <div class="note">
          <mat-icon>info</mat-icon>
          <span>They will be signed out everywhere and must use the new password. Pass it on privately.</span>
        </div>

        @if (error(); as message) {
          <div class="alert" role="alert">
            <mat-icon>error</mat-icon>
            <span>{{ message }}</span>
          </div>
        }

        <div class="pw-row">
          <mat-form-field appearance="outline">
            <mat-label>New password</mat-label>
            <input
              matInput
              formControlName="password"
              autocomplete="new-password"
              [type]="show() ? 'text' : 'password'"
            />
            <button
              mat-icon-button
              matSuffix
              type="button"
              (click)="show.set(!show())"
              [attr.aria-label]="show() ? 'Hide password' : 'Show password'"
            >
              <mat-icon>{{ show() ? 'visibility' : 'visibility_off' }}</mat-icon>
            </button>
            <mat-hint>At least {{ minPassword }} characters</mat-hint>
            @if (form.controls.password.invalid) {
              <mat-error>Use at least {{ minPassword }} characters</mat-error>
            }
          </mat-form-field>
          <button mat-stroked-button type="button" (click)="generate()">Suggest one</button>
        </div>
      </mat-dialog-content>

      <mat-dialog-actions align="end">
        <button mat-button type="button" mat-dialog-close [disabled]="saving()">Cancel</button>
        <button mat-flat-button type="submit" [disabled]="saving()">
          @if (saving()) {
            <mat-spinner diameter="20" />
          } @else {
            Set password
          }
        </button>
      </mat-dialog-actions>
    </form>
  `,
  styleUrl: './dialog.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PasswordDialog {
  private readonly api = inject(UsersService);
  private readonly ref = inject<MatDialogRef<PasswordDialog, string>>(MatDialogRef);
  protected readonly data = inject<PasswordDialogData>(MAT_DIALOG_DATA);
  protected readonly minPassword = MIN_PASSWORD;

  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly show = signal(false);
  protected readonly form = inject(NonNullableFormBuilder).group({
    password: ['', [Validators.required, Validators.minLength(MIN_PASSWORD)]],
  });

  protected generate(): void {
    this.form.controls.password.setValue(generatePassword());
    this.show.set(true);
  }

  protected save(): void {
    if (this.saving()) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const password = this.form.controls.password.value;
    this.saving.set(true);
    this.error.set(null);
    this.api.setPassword(this.data.user.id, password).subscribe({
      next: () => this.ref.close(password),
      error: (err: unknown) => {
        this.error.set(messageFrom(err));
        this.saving.set(false);
      },
    });
  }
}
