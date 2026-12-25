import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { map, of, switchMap, tap } from 'rxjs';
import { messageFrom } from '../../core/errors';
import { Tenant } from '../../core/models';
import { isDuplicateEmail, portalUserPayload } from './tenant-form';
import { TenantsService } from './tenants.service';

export interface PortalLoginDialogData {
  tenant: Tenant;
}

// Creates a login for a tenant and links it to them, in two steps. If the second step fails after the
// login was created, pressing the button again only retries the link (it won't try to create the login twice).
@Component({
  selector: 'app-portal-login-dialog',
  imports: [
    ReactiveFormsModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    MatButtonModule,
    MatIconModule,
    MatProgressSpinnerModule,
  ],
  templateUrl: './portal-login-dialog.html',
  styleUrl: './portal-login-dialog.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PortalLoginDialog {
  private readonly api = inject(TenantsService);
  private readonly ref = inject<MatDialogRef<PortalLoginDialog, boolean>>(MatDialogRef);
  protected readonly data = inject<PortalLoginDialogData>(MAT_DIALOG_DATA);

  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly hidePassword = signal(true);
  private createdUserId: string | null = null;

  protected readonly form = inject(NonNullableFormBuilder).group({
    email: [this.data.tenant.email ?? '', [Validators.required, Validators.pattern(/^\S+@\S+\.\S+$/)]],
    password: ['', [Validators.required, Validators.minLength(8)]],
  });

  protected save(): void {
    if (this.saving()) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    const payload = portalUserPayload(this.data.tenant, this.form.getRawValue());
    this.saving.set(true);
    this.error.set(null);

    const userId$ = this.createdUserId
      ? of(this.createdUserId)
      : this.api.createPortalUser(payload).pipe(
          map((user) => user.id),
          tap((id) => (this.createdUserId = id)),
        );

    userId$.pipe(switchMap((id) => this.api.update(this.data.tenant.id, { user: id }))).subscribe({
      next: () => this.ref.close(true),
      error: (err: unknown) => {
        const message = messageFrom(err);
        if (this.createdUserId) {
          this.error.set(`The login was created, but linking it to ${this.data.tenant.name} failed: ${message} Press the button again to retry.`);
        } else {
          this.error.set(isDuplicateEmail(message) ? 'That email already has a login. Use a different email.' : message);
        }
        this.saving.set(false);
      },
    });
  }
}
