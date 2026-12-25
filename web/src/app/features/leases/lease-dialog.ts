import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, ValidatorFn, Validators } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';
import { forkJoin } from 'rxjs';
import { messageFrom } from '../../core/errors';
import { Lease, PaymentFrequency } from '../../core/models';
import { RENT_PERIODS, RentPeriod } from '../../core/rent';
import {
  FREQUENCIES,
  LeaseFormValue,
  UnitOption,
  addYearMinusDay,
  canEditField,
  formFromLease,
  groupUnits,
  isEndAfterStart,
  payloadFromForm,
  unitOptionText,
} from './lease-form';
import { LeasesService, TenantOption } from './leases.service';

export interface LeaseDialogData {
  lease: Lease | null; // null = drafting a new lease
  defaults: { unit: string; tenant: string }; // from the filters that were active on the list
  currency: string;
}

const endAfterStart: ValidatorFn = (control) => {
  const start = control.parent?.get('startDate')?.value as string | undefined;
  const end = control.value as string;
  return start && end && !isEndAfterStart(start, end) ? { endBeforeStart: true } : null;
};

@Component({
  selector: 'app-lease-dialog',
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
  templateUrl: './lease-dialog.html',
  styleUrl: './lease-dialog.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LeaseDialog {
  private readonly api = inject(LeasesService);
  private readonly ref = inject<MatDialogRef<LeaseDialog, Lease>>(MatDialogRef);
  protected readonly data = inject<LeaseDialogData>(MAT_DIALOG_DATA);

  protected readonly editing = this.data.lease !== null;
  protected readonly status = this.data.lease?.status ?? 'draft';
  // A live lease keeps its unit, tenant, dates and rent: those change by renewing or ending it.
  protected readonly limited = this.editing && this.status !== 'draft';
  protected readonly frequencies = FREQUENCIES;
  protected readonly rentPeriods = RENT_PERIODS;
  protected readonly unitText = unitOptionText;
  // Shown (read-only) instead of the picker when editing: a lease never moves to another unit.
  protected readonly unitLabel = this.data.lease
    ? `${this.data.lease.unit.unitNumber} · ${this.data.lease.unit.property?.name ?? ''}`
    : '';

  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly loadingOptions = signal(false);
  private readonly units = signal<UnitOption[]>([]);
  private readonly loadedTenants = signal<TenantOption[]>([]);

  protected readonly unitGroups = computed(() => groupUnits(this.units()));
  // A tenant who was switched off since the draft was made is kept in the list, so the draft still shows them.
  protected readonly tenants = computed(() => {
    const list = this.loadedTenants();
    const current = this.data.lease?.tenant;
    return current && !list.some((t) => t.id === current.id)
      ? [...list, { id: current.id, name: current.name, phone: current.phone ?? '' }]
      : list;
  });

  protected readonly form = inject(NonNullableFormBuilder).group({
    unit: ['', Validators.required],
    tenant: ['', Validators.required],
    startDate: ['', Validators.required],
    endDate: ['', [Validators.required, endAfterStart]],
    rentAmount: [null as number | null, Validators.min(0)],
    rentPeriod: ['monthly' as RentPeriod],
    depositAmount: [null as number | null, Validators.min(0)],
    paymentFrequency: ['monthly' as PaymentFrequency],
    dueDay: [1, [Validators.required, Validators.min(1), Validators.max(28), Validators.pattern(/^\d+$/)]],
    notes: ['', Validators.maxLength(2000)],
  });

  constructor() {
    this.form.setValue(formFromLease(this.data.lease, this.data.defaults));

    if (this.editing) {
      for (const [name, control] of Object.entries(this.form.controls)) {
        if (!canEditField(this.status, name as keyof LeaseFormValue)) control.disable();
      }
    }

    // Typing a start date suggests a 12-month end date (only while the end date is still empty).
    this.form.controls.startDate.valueChanges.pipe(takeUntilDestroyed()).subscribe((start) => {
      const end = this.form.controls.endDate;
      if (!end.value && start) end.setValue(addYearMinusDay(start));
      end.updateValueAndValidity();
    });

    if (!this.limited) {
      this.loadingOptions.set(true);
      forkJoin({ units: this.api.unitOptions(), tenants: this.api.tenantOptions() })
        .pipe(takeUntilDestroyed())
        .subscribe({
          next: ({ units, tenants }) => {
            this.units.set(units);
            this.loadedTenants.set(tenants);
            this.loadingOptions.set(false);
          },
          error: (err: unknown) => {
            this.error.set(`The list of units and tenants could not be loaded: ${messageFrom(err)}`);
            this.loadingOptions.set(false);
          },
        });
    }
  }

  // Choosing a unit fills in its rent (and what it is per) and deposit, unless the person already typed their own.
  protected onUnitChange(unitId: string): void {
    const unit = this.units().find((u) => u.id === unitId);
    if (!unit) return;
    const { rentAmount, rentPeriod, depositAmount } = this.form.controls;
    if (rentAmount.pristine) {
      rentAmount.setValue(unit.rentAmount);
      rentPeriod.setValue(unit.rentPeriod ?? 'monthly');
    }
    if (depositAmount.pristine) depositAmount.setValue(unit.depositAmount);
  }

  protected save(): void {
    if (this.saving()) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    const payload = payloadFromForm(this.form.getRawValue(), this.editing ? 'edit' : 'create', this.status);
    this.saving.set(true);
    this.error.set(null);
    const call = this.data.lease ? this.api.update(this.data.lease.id, payload) : this.api.create(payload);
    call.subscribe({
      next: (saved) => this.ref.close(saved),
      error: (err: unknown) => {
        this.error.set(messageFrom(err));
        this.saving.set(false);
      },
    });
  }
}
