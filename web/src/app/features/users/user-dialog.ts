import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';
import { messageFrom } from '../../core/errors';
import { Role, User } from '../../core/models';
import {
  EMAIL_PATTERN,
  MIN_PASSWORD,
  STAFF_ROLE_OPTIONS,
  canChangeRole,
  createPayload,
  generatePassword,
  roleHelp,
  roleLabel,
  updatePayload,
} from './users-form';
import { UsersService } from './users.service';

export interface UserDialogData {
  user: User | null; // null = a new login
  meId: string | null;
}

@Component({
  selector: 'app-user-dialog',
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
  templateUrl: './user-dialog.html',
  styleUrl: './dialog.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class UserDialog {
  private readonly api = inject(UsersService);
  private readonly ref = inject<MatDialogRef<UserDialog, User>>(MatDialogRef);
  protected readonly data = inject<UserDialogData>(MAT_DIALOG_DATA);

  protected readonly existing = this.data.user;
  protected readonly roles = STAFF_ROLE_OPTIONS;
  protected readonly roleLabel = roleLabel;
  // A person cannot change their own role, and a tenant login stays a tenant login.
  protected readonly roleLocked = this.existing ? !canChangeRole(this.existing, { id: this.data.meId ?? '' }) : false;
  protected readonly minPassword = MIN_PASSWORD;

  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly showPassword = signal(false);

  protected readonly form = inject(NonNullableFormBuilder).group({
    name: [this.existing?.name ?? '', [Validators.required, Validators.maxLength(100)]],
    email: [this.existing?.email ?? '', [Validators.required, Validators.pattern(EMAIL_PATTERN)]],
    phone: [this.existing?.phone ?? '', Validators.maxLength(30)],
    role: [(this.existing?.role ?? 'manager') as Role, Validators.required],
    password: ['', this.existing ? [] : [Validators.required, Validators.minLength(MIN_PASSWORD)]],
  });

  private readonly chosenRole = toSignal(this.form.controls.role.valueChanges, {
    initialValue: this.form.controls.role.value,
  });
  protected readonly help = computed(() => roleHelp(this.chosenRole()));

  constructor() {
    if (this.existing) this.form.controls.email.disable(); // the email is the login and stays as it is
    if (this.roleLocked) this.form.controls.role.disable();
  }

  protected generate(): void {
    this.form.controls.password.setValue(generatePassword());
    this.showPassword.set(true);
  }

  protected save(): void {
    if (this.saving()) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const v = this.form.getRawValue();
    let request$;
    if (this.existing) {
      const patch = updatePayload(this.existing, v);
      if (Object.keys(patch).length === 0) {
        this.ref.close(); // nothing changed
        return;
      }
      request$ = this.api.update(this.existing.id, patch);
    } else {
      request$ = this.api.create(createPayload(v));
    }
    this.saving.set(true);
    this.error.set(null);
    request$.subscribe({
      next: (user) => this.ref.close(user),
      error: (err: unknown) => {
        this.error.set(messageFrom(err));
        this.saving.set(false);
      },
    });
  }
}
