import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatMenuModule } from '@angular/material/menu';
import { MatPaginatorModule, PageEvent } from '@angular/material/paginator';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatTableModule } from '@angular/material/table';
import { Subject, catchError, debounceTime, distinctUntilChanged, filter, of, switchMap, tap } from 'rxjs';
import { AuthService } from '../../core/auth.service';
import { messageFrom } from '../../core/errors';
import { currencyFormatter } from '../../core/format';
import { Unit, UnitStatus } from '../../core/models';
import { can } from '../../core/nav';
import { perText } from '../../core/rent';
import { SettingsService } from '../../core/settings.service';
import { confirm } from '../../shared/confirm-dialog';
import { UNIT_STATUSES, layoutDetails, layoutSummary, statusLabel } from './unit-form';
import { UnitDialog, UnitDialogData } from './unit-dialog';
import { PropertyOption, UnitsService } from './units.service';

@Component({
  selector: 'app-units',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    MatTableModule,
    MatPaginatorModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatButtonModule,
    MatIconModule,
    MatMenuModule,
    MatProgressBarModule,
  ],
  templateUrl: './units.html',
  styleUrl: './units.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Units {
  private readonly api = inject(UnitsService);
  private readonly auth = inject(AuthService);
  private readonly settings = inject(SettingsService);
  private readonly dialog = inject(MatDialog);
  private readonly snack = inject(MatSnackBar);
  private readonly destroyRef = inject(DestroyRef);
  private readonly route = inject(ActivatedRoute);

  protected readonly canEdit = computed(() => can(this.auth.role(), 'admin', 'manager'));
  protected readonly canDelete = computed(() => can(this.auth.role(), 'admin'));
  // Everyone gets the actions menu: it holds "View leases" besides the editing actions.
  protected readonly columns = ['unit', 'layout', 'rent', 'status', 'actions'];

  protected readonly statuses = UNIT_STATUSES;
  protected readonly bedroomOptions = [0, 1, 2, 3, 4, 5];
  protected readonly statusLabel = statusLabel;
  protected readonly layoutSummary = layoutSummary;
  protected readonly layoutDetails = layoutDetails;

  private readonly formatter = computed(() => currencyFormatter(this.settings.currency(), { maxDecimals: 2 }));
  protected readonly money = (value: number): string => this.formatter()(value);
  protected readonly perText = perText;

  // What the person asked to see. Links such as /units?property=...&status=vacant pre-fill the filters.
  protected readonly search = new FormControl('', { nonNullable: true });
  protected readonly query = signal('');
  protected readonly property = signal(this.route.snapshot.queryParamMap.get('property') ?? '');
  protected readonly status = signal(this.validStatus(this.route.snapshot.queryParamMap.get('status')));
  protected readonly bedrooms = signal('');
  protected readonly pageIndex = signal(0);
  protected readonly pageSize = signal(10);

  // What came back
  protected readonly rows = signal<Unit[]>([]);
  protected readonly total = signal(0);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly properties = signal<PropertyOption[] | null>(null); // null until loaded

  protected readonly hasFilters = computed(
    () => this.query() !== '' || this.property() !== '' || this.status() !== '' || this.bedrooms() !== '',
  );

  private readonly refresh$ = new Subject<void>();

  constructor() {
    this.settings.load();

    this.api
      .propertyOptions()
      .pipe(takeUntilDestroyed())
      .subscribe({
        next: (list) => this.properties.set(list),
        error: () => this.properties.set(null), // the filter just stays short; the list still works
      });

    // switchMap drops the answer to an older request if a newer one was made meanwhile.
    this.refresh$
      .pipe(
        tap(() => {
          this.loading.set(true);
          this.error.set(null);
        }),
        switchMap(() =>
          this.api
            .list({
              page: this.pageIndex() + 1,
              limit: this.pageSize(),
              search: this.query(),
              property: this.property(),
              status: this.status(),
              bedrooms: this.bedrooms(),
            })
            .pipe(
              catchError((err: unknown) => {
                this.error.set(messageFrom(err));
                return of(null);
              }),
            ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((res) => {
        if (!res) {
          this.loading.set(false);
          return;
        }
        // Deleted the last row of the last page: step back one page and ask again.
        if (res.data.length === 0 && res.meta.total > 0 && this.pageIndex() > 0) {
          this.pageIndex.set(Math.max(0, Math.ceil(res.meta.total / this.pageSize()) - 1));
          this.refresh$.next();
          return;
        }
        this.rows.set(res.data);
        this.total.set(res.meta.total);
        this.loading.set(false);
      });

    this.search.valueChanges
      .pipe(debounceTime(300), distinctUntilChanged(), takeUntilDestroyed())
      .subscribe((text) => {
        this.query.set(text.trim());
        this.pageIndex.set(0);
        this.reload();
      });

    this.reload();
  }

  private validStatus(value: string | null): string {
    return UNIT_STATUSES.some((s) => s.value === value) ? (value as string) : '';
  }

  protected reload(): void {
    this.refresh$.next();
  }

  protected onProperty(value: string): void {
    this.property.set(value);
    this.pageIndex.set(0);
    this.reload();
  }

  protected onStatus(value: string): void {
    this.status.set(value);
    this.pageIndex.set(0);
    this.reload();
  }

  protected onBedrooms(value: string): void {
    this.bedrooms.set(value);
    this.pageIndex.set(0);
    this.reload();
  }

  protected onPage(event: PageEvent): void {
    this.pageIndex.set(event.pageIndex);
    this.pageSize.set(event.pageSize);
    this.reload();
  }

  protected clearFilters(): void {
    this.search.setValue('', { emitEvent: false });
    this.query.set('');
    this.property.set('');
    this.status.set('');
    this.bedrooms.set('');
    this.pageIndex.set(0);
    this.reload();
  }

  protected add(): void {
    this.openDialog(null, 'Unit added');
  }

  protected edit(unit: Unit): void {
    this.openDialog(unit, 'Changes saved');
  }

  private openDialog(unit: Unit | null, doneMessage: string): void {
    this.dialog
      .open<UnitDialog, UnitDialogData, Unit>(UnitDialog, {
        data: {
          unit,
          properties: this.properties() ?? [],
          defaultProperty: this.property(),
          currency: this.settings.currency() ?? 'USD',
        },
        width: '680px',
        maxWidth: '95vw',
        autoFocus: 'first-tabbable',
      })
      .afterClosed()
      .pipe(filter((saved): saved is Unit => !!saved), takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.snack.open(doneMessage, 'OK', { duration: 4000 });
        this.reload();
      });
  }

  // Quick switch between vacant and under maintenance (occupied units are controlled by their lease).
  protected setStatus(unit: Unit, status: UnitStatus): void {
    this.api
      .update(unit.id, { status })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.snack.open(`Unit ${unit.unitNumber} marked ${statusLabel(status).toLowerCase()}`, 'OK', { duration: 4000 });
          this.reload();
        },
        error: (err: unknown) => this.snack.open(messageFrom(err), 'OK', { duration: 8000 }),
      });
  }

  protected remove(unit: Unit): void {
    confirm(this.dialog, {
      title: 'Delete this unit?',
      message:
        `Unit ${unit.unitNumber} in ${unit.property.name} will be deleted for good.\n\n` +
        'A unit that has had a lease or maintenance request cannot be deleted.',
      confirmLabel: 'Delete',
      danger: true,
    })
      .pipe(
        filter((yes) => yes),
        switchMap(() => this.api.remove(unit.id)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: () => {
          this.snack.open('Unit deleted', 'OK', { duration: 4000 });
          this.reload();
        },
        // For example "Unit has lease history and cannot be deleted."
        error: (err: unknown) => this.snack.open(messageFrom(err), 'OK', { duration: 9000 }),
      });
  }
}
