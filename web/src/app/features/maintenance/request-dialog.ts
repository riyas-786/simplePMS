import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, ValidatorFn, Validators } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';
import { messageFrom } from '../../core/errors';
import { MaintenanceCategory, MaintenancePriority, MaintenanceRequest, Role } from '../../core/models';
import { PropertyOption, UnitsService } from '../units/units.service';
import {
  CATEGORIES,
  PRIORITIES,
  createPayload,
  editFormFrom,
  hasAtMostTwoDecimals,
  isFullEditor,
  updatePayload,
} from './maintenance-form';
import { MaintenanceService, UnitOption } from './maintenance.service';

export interface RequestDialogData {
  request: MaintenanceRequest | null; // null = a new request
  role: Role | null;
  currency: string;
}

// "New request" for managers and admins, and "Edit" for managers, admins and maintenance staff
// (maintenance staff only see the schedule, the real cost and the resolution notes).
@Component({
  selector: 'app-request-dialog',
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
  templateUrl: './request-dialog.html',
  styleUrl: './dialog.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RequestDialog {
  private readonly api = inject(MaintenanceService);
  private readonly unitsApi = inject(UnitsService);
  private readonly ref = inject<MatDialogRef<RequestDialog, MaintenanceRequest>>(MatDialogRef);
  private readonly fb = inject(NonNullableFormBuilder);
  protected readonly data = inject<RequestDialogData>(MAT_DIALOG_DATA);

  protected readonly existing = this.data.request;
  protected readonly full = this.existing === null || isFullEditor(this.data.role);
  protected readonly categories = CATEGORIES;
  protected readonly priorities = PRIORITIES;

  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly properties = signal<PropertyOption[]>([]);
  protected readonly units = signal<UnitOption[]>([]);
  protected readonly loadingLists = signal(false);

  private readonly twoDecimals: ValidatorFn = (c) =>
    typeof c.value === 'number' && !hasAtMostTwoDecimals(c.value) ? { decimals: true } : null;

  private readonly was = this.existing ? editFormFrom(this.existing) : null;

  protected readonly form = this.fb.group({
    property: ['', this.existing ? [] : [Validators.required]],
    unit: [''],
    title: [this.was?.title ?? '', [Validators.required, Validators.minLength(3), Validators.maxLength(150)]],
    description: [this.was?.description ?? '', [Validators.required, Validators.maxLength(4000)]],
    category: [(this.was?.category ?? 'other') as MaintenanceCategory],
    priority: [(this.was?.priority ?? 'medium') as MaintenancePriority],
    permissionToEnter: [this.was?.permissionToEnter ?? false],
    accessNotes: [this.was?.accessNotes ?? '', Validators.maxLength(500)],
    scheduledFor: [this.was?.scheduledFor ?? ''],
    estimatedCost: [this.was?.estimatedCost ?? (null as number | null), [Validators.min(0), this.twoDecimals]],
    actualCost: [this.was?.actualCost ?? (null as number | null), [Validators.min(0), this.twoDecimals]],
    resolutionNotes: [this.was?.resolutionNotes ?? '', Validators.maxLength(2000)],
  });

  constructor() {
    if (!this.existing) {
      this.loadingLists.set(true);
      this.unitsApi
        .propertyOptions()
        .pipe(takeUntilDestroyed())
        .subscribe({
          next: (list) => {
            this.properties.set(list.filter((p) => p.isActive));
            this.loadingLists.set(false);
          },
          error: (err: unknown) => {
            this.error.set(`The properties could not be loaded: ${messageFrom(err)}`);
            this.loadingLists.set(false);
          },
        });
    }
  }

  protected onProperty(propertyId: string): void {
    this.form.controls.unit.setValue('');
    this.units.set([]);
    if (!propertyId) return;
    this.loadingLists.set(true);
    this.api.unitsOf(propertyId).subscribe({
      next: (list) => {
        this.units.set(list);
        this.loadingLists.set(false);
      },
      error: (err: unknown) => {
        this.error.set(`The units could not be loaded: ${messageFrom(err)}`);
        this.loadingLists.set(false);
      },
    });
  }

  protected save(): void {
    if (this.saving()) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const v = this.form.getRawValue();
    const request$ = this.existing
      ? (() => {
          const patch = updatePayload(this.data.role, this.existing, v);
          return Object.keys(patch).length === 0 ? null : this.api.update(this.existing.id, patch);
        })()
      : this.api.create(createPayload(v));

    if (request$ === null) {
      this.ref.close(); // nothing changed
      return;
    }
    this.saving.set(true);
    this.error.set(null);
    request$.subscribe({
      next: (result) => this.ref.close(result),
      error: (err: unknown) => {
        this.error.set(messageFrom(err));
        this.saving.set(false);
      },
    });
  }
}
