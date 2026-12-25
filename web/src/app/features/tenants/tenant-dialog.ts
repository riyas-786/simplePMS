import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, ValidatorFn, Validators } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { Attachments } from '../../shared/attachments/attachments';
import { messageFrom } from '../../core/errors';
import { IdType, Tenant } from '../../core/models';
import { ID_TYPES, formFromTenant, isFutureDate, payloadFromForm } from './tenant-form';
import { TenantsService } from './tenants.service';

export interface TenantDialogData {
  tenant: Tenant | null; // null = adding a new one
}

const notInFuture: ValidatorFn = (control) => (control.value && isFutureDate(control.value) ? { future: true } : null);
const EMAIL_SHAPE = /^\S+@\S+\.\S+$/;

@Component({
  selector: 'app-tenant-dialog',
  imports: [
    ReactiveFormsModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatSlideToggleModule,
    MatButtonModule,
    MatIconModule,
    MatProgressSpinnerModule,
    Attachments,
  ],
  templateUrl: './tenant-dialog.html',
  styleUrl: './tenant-dialog.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TenantDialog {
  private readonly api = inject(TenantsService);
  private readonly ref = inject<MatDialogRef<TenantDialog, Tenant>>(MatDialogRef);
  protected readonly data = inject<TenantDialogData>(MAT_DIALOG_DATA);

  protected readonly editing = this.data.tenant !== null;
  protected readonly idTypes = ID_TYPES;
  protected readonly today = new Date().toISOString().slice(0, 10);
  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly form = inject(NonNullableFormBuilder).group({
    name: ['', [Validators.required, Validators.maxLength(150)]],
    phone: ['', [Validators.required, Validators.minLength(3), Validators.maxLength(30)]],
    email: ['', [Validators.email, Validators.pattern(EMAIL_SHAPE)]],
    idType: ['' as IdType | ''],
    idNumber: ['', Validators.maxLength(50)],
    nationality: ['', Validators.maxLength(60)],
    dateOfBirth: ['', notInFuture],
    ecName: [''],
    ecPhone: [''],
    ecRelation: [''],
    notes: ['', Validators.maxLength(2000)],
    isActive: [true],
  });

  constructor() {
    this.form.setValue(formFromTenant(this.data.tenant));
  }

  protected save(): void {
    if (this.saving()) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    const payload = payloadFromForm(this.form.getRawValue(), this.editing ? 'update' : 'create');
    this.saving.set(true);
    this.error.set(null);
    const call = this.data.tenant ? this.api.update(this.data.tenant.id, payload) : this.api.create(payload);
    call.subscribe({
      next: (saved) => this.ref.close(saved),
      error: (err: unknown) => {
        this.error.set(messageFrom(err));
        this.saving.set(false);
      },
    });
  }
}
