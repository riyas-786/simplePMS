import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { AuthService } from '../../core/auth.service';
import { messageFrom } from '../../core/errors';
import { PersonRef, Property, PropertyType } from '../../core/models';
import { can } from '../../core/nav';
import { PROPERTY_TYPES, formFromProperty, payloadFromForm } from './property-form';
import { PropertiesService } from './properties.service';

export interface PropertyDialogData {
  property: Property | null; // null = adding a new one
}

@Component({
  selector: 'app-property-dialog',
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
  ],
  templateUrl: './property-dialog.html',
  styleUrl: './property-dialog.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PropertyDialog {
  private readonly api = inject(PropertiesService);
  private readonly ref = inject<MatDialogRef<PropertyDialog, Property>>(MatDialogRef);
  protected readonly data = inject<PropertyDialogData>(MAT_DIALOG_DATA);

  protected readonly editing = this.data.property !== null;
  // Only admins may list users, so only they get the manager picker.
  protected readonly isAdmin = can(inject(AuthService).role(), 'admin');
  protected readonly types = PROPERTY_TYPES;
  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);

  private readonly loadedManagers = signal<PersonRef[]>([]);
  // Keep the current manager in the list even if they are no longer in the loaded options.
  protected readonly managers = computed(() => {
    const list = this.loadedManagers();
    const current = this.data.property?.manager;
    return current && !list.some((m) => m.id === current.id) ? [...list, current] : list;
  });

  protected readonly form = inject(NonNullableFormBuilder).group({
    name: ['', [Validators.required, Validators.maxLength(150)]],
    type: ['residential' as PropertyType, Validators.required],
    line1: ['', Validators.required],
    line2: [''],
    city: ['', Validators.required],
    state: [''],
    country: ['', Validators.required],
    postalCode: [''],
    description: ['', Validators.maxLength(2000)],
    amenities: [''],
    manager: [''],
    isActive: [true],
  });

  constructor() {
    this.form.setValue(formFromProperty(this.data.property));
    if (this.isAdmin) {
      this.api
        .managerOptions()
        .pipe(takeUntilDestroyed())
        .subscribe({
          next: (list) => this.loadedManagers.set(list),
          error: () => {
            /* the picker just stays short; saving still works */
          },
        });
    }
  }

  protected save(): void {
    if (this.saving()) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    const payload = payloadFromForm(this.form.getRawValue(), this.editing ? 'update' : 'create');
    if (!this.isAdmin) delete payload.manager; // never touch the manager unless an admin chose it

    this.saving.set(true);
    this.error.set(null);
    const call = this.data.property ? this.api.update(this.data.property.id, payload) : this.api.create(payload);
    call.subscribe({
      next: (saved) => this.ref.close(saved),
      error: (err: unknown) => {
        this.error.set(messageFrom(err));
        this.saving.set(false);
      },
    });
  }
}
