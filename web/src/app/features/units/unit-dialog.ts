import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';
import { messageFrom } from '../../core/errors';
import { Unit, UnitStatus } from '../../core/models';
import { RENT_PERIODS, RentPeriod } from '../../core/rent';
import { EDITABLE_STATUSES, formFromUnit, isDuplicateUnit, payloadFromForm } from './unit-form';
import { PropertyOption, UnitsService } from './units.service';

export interface UnitDialogData {
  unit: Unit | null; // null = adding a new one
  properties: PropertyOption[];
  defaultProperty: string; // the property filter that was active when "Add unit" was pressed
  currency: string;
}

@Component({
  selector: 'app-unit-dialog',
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
  templateUrl: './unit-dialog.html',
  styleUrl: './unit-dialog.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class UnitDialog {
  private readonly api = inject(UnitsService);
  private readonly ref = inject<MatDialogRef<UnitDialog, Unit>>(MatDialogRef);
  protected readonly data = inject<UnitDialogData>(MAT_DIALOG_DATA);

  protected readonly editing = this.data.unit !== null;
  // While a lease is active, the lease decides whether the unit is occupied; people cannot change the status.
  protected readonly lockStatus = this.data.unit?.status === 'occupied';
  protected readonly statuses = EDITABLE_STATUSES;
  protected readonly rentPeriods = RENT_PERIODS;
  // New units can only go into active properties.
  protected readonly activeProperties = computed(() => this.data.properties.filter((p) => p.isActive));
  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly form = inject(NonNullableFormBuilder).group({
    property: ['', Validators.required],
    unitNumber: ['', [Validators.required, Validators.maxLength(30)]],
    floor: [null as number | null, Validators.pattern(/^-?\d+$/)],
    bedrooms: [1, [Validators.required, Validators.min(0)]],
    bathrooms: [1, [Validators.required, Validators.min(0)]],
    areaSqft: [null as number | null, Validators.min(0)],
    rentAmount: [null as number | null, [Validators.required, Validators.min(0)]],
    rentPeriod: ['monthly' as RentPeriod],
    depositAmount: [0, [Validators.required, Validators.min(0)]],
    status: ['vacant' as UnitStatus],
    amenities: [''],
    notes: ['', Validators.maxLength(2000)],
  });

  constructor() {
    this.form.setValue(formFromUnit(this.data.unit, this.data.defaultProperty));
    if (this.editing) this.form.controls.property.disable(); // a unit never moves to another property
    if (this.lockStatus) this.form.controls.status.disable();
  }

  protected save(): void {
    if (this.saving()) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    const payload = payloadFromForm(this.form.getRawValue(), this.editing ? 'update' : 'create', {
      lockStatus: this.lockStatus,
    });

    this.saving.set(true);
    this.error.set(null);
    const call = this.data.unit ? this.api.update(this.data.unit.id, payload) : this.api.create(payload);
    call.subscribe({
      next: (saved) => this.ref.close(saved),
      error: (err: unknown) => {
        const message = messageFrom(err);
        this.error.set(isDuplicateUnit(message) ? 'This property already has a unit with that number.' : message);
        this.saving.set(false);
      },
    });
  }
}
