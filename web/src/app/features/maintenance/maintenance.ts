import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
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
import { formatDate } from '../../core/format';
import { Assignee, MaintenanceRequest } from '../../core/models';
import { can } from '../../core/nav';
import { SettingsService } from '../../core/settings.service';
import { PropertyOption, UnitsService } from '../units/units.service';
import { MaintenanceDetailsDialog, DetailsDialogData } from './details-dialog';
import { openAssign, openCharge, openRequestForm, openStatus } from './maintenance-actions';
import {
  CATEGORIES,
  PRIORITIES,
  SORTS,
  VIEWS,
  canAssign,
  canChangeStatus,
  canCharge,
  canCreate,
  canEdit,
  categoryLabel,
  parseListQuery,
  priorityLabel,
  statusLabel,
  viewParams,
} from './maintenance-form';
import { MaintenanceService } from './maintenance.service';

@Component({
  selector: 'app-maintenance',
  imports: [
    ReactiveFormsModule,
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
  templateUrl: './maintenance.html',
  styleUrl: './maintenance.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Maintenance {
  private readonly api = inject(MaintenanceService);
  private readonly unitsApi = inject(UnitsService);
  private readonly auth = inject(AuthService);
  private readonly settings = inject(SettingsService);
  private readonly dialog = inject(MatDialog);
  private readonly snack = inject(MatSnackBar);
  private readonly destroyRef = inject(DestroyRef);
  private readonly route = inject(ActivatedRoute);

  protected readonly role = this.auth.role;
  protected readonly isMaintenance = computed(() => this.role() === 'maintenance');
  protected readonly canCreate = computed(() => canCreate(this.role()));
  protected readonly isManager = computed(() => can(this.role(), 'admin', 'manager'));
  protected readonly columns = ['request', 'where', 'priority', 'status', 'assigned', 'actions'];

  protected readonly views = VIEWS;
  protected readonly priorities = PRIORITIES;
  protected readonly categories = CATEGORIES;
  protected readonly sorts = SORTS;
  protected readonly formatDate = formatDate;
  protected readonly categoryLabel = categoryLabel;
  protected readonly priorityLabel = priorityLabel;
  protected readonly statusLabel = statusLabel;
  protected readonly canAssign = (r: MaintenanceRequest): boolean => canAssign(this.role(), r.status);
  protected readonly canChangeStatus = (r: MaintenanceRequest): boolean => canChangeStatus(this.role(), r.status);
  protected readonly canEdit = (r: MaintenanceRequest): boolean => canEdit(this.role(), r.status);
  protected readonly canCharge = (r: MaintenanceRequest): boolean => canCharge(this.role(), r);

  // What the person asked to see. Links such as /maintenance?unassigned=true pre-fill these.
  private readonly initial = parseListQuery((key) => this.route.snapshot.queryParamMap.get(key));
  protected readonly view = signal(this.initial.view ?? 'active');
  protected readonly priority = signal(this.initial.priority);
  protected readonly category = signal('');
  protected readonly property = signal(this.initial.property);
  protected readonly assignee = signal('');
  protected readonly sort = signal('priority');
  protected readonly search = new FormControl('', { nonNullable: true });
  private readonly searchText = signal('');
  protected readonly pageIndex = signal(0);
  protected readonly pageSize = signal(10);

  protected readonly properties = signal<PropertyOption[]>([]);
  protected readonly assignees = signal<Assignee[]>([]);

  protected readonly rows = signal<MaintenanceRequest[]>([]);
  protected readonly total = signal(0);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly hasFilters = computed(
    () =>
      this.view() !== 'active' ||
      this.priority() !== '' ||
      this.category() !== '' ||
      this.property() !== '' ||
      this.assignee() !== '' ||
      this.searchText() !== '',
  );

  private readonly refresh$ = new Subject<void>();

  constructor() {
    this.settings.load();

    this.unitsApi
      .propertyOptions()
      .pipe(takeUntilDestroyed())
      .subscribe({ next: (list) => this.properties.set(list), error: () => this.properties.set([]) });
    if (this.isManager()) {
      this.api
        .assignees()
        .pipe(takeUntilDestroyed())
        .subscribe({ next: (list) => this.assignees.set(list), error: () => this.assignees.set([]) });
    }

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
              ...viewParams(this.view()),
              priority: this.priority(),
              category: this.category(),
              property: this.property(),
              assignedTo: this.assignee(),
              search: this.searchText(),
              sort: this.sort(),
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
        // Removed the last row of the last page: step back one page and ask again.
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
        this.searchText.set(text.trim());
        this.pageIndex.set(0);
        this.reload();
      });

    this.reload();
  }

  protected reload(): void {
    this.refresh$.next();
  }

  private change(apply: () => void): void {
    apply();
    this.pageIndex.set(0);
    this.reload();
  }

  protected onView(v: string): void {
    this.change(() => this.view.set(v));
  }
  protected onPriority(v: string): void {
    this.change(() => this.priority.set(v));
  }
  protected onCategory(v: string): void {
    this.change(() => this.category.set(v));
  }
  protected onProperty(v: string): void {
    this.change(() => this.property.set(v));
  }
  protected onAssignee(v: string): void {
    this.change(() => this.assignee.set(v));
  }
  protected onSort(v: string): void {
    this.change(() => this.sort.set(v));
  }

  protected onPage(event: PageEvent): void {
    this.pageIndex.set(event.pageIndex);
    this.pageSize.set(event.pageSize);
    this.reload();
  }

  protected clearFilters(): void {
    this.search.setValue('', { emitEvent: false });
    this.searchText.set('');
    this.view.set('active');
    this.priority.set('');
    this.category.set('');
    this.property.set('');
    this.assignee.set('');
    this.pageIndex.set(0);
    this.reload();
  }

  private currency(): string {
    return this.settings.currency() ?? 'USD';
  }

  private done(message: string): void {
    this.snack.open(message, 'OK', { duration: 5000 });
    this.reload();
  }

  protected create(): void {
    openRequestForm(this.dialog, null, this.role(), this.currency())
      .pipe(filter((r): r is MaintenanceRequest => !!r), takeUntilDestroyed(this.destroyRef))
      .subscribe((r) => this.done(`Request ${r.requestNumber} created.`));
  }

  protected edit(r: MaintenanceRequest): void {
    openRequestForm(this.dialog, r, this.role(), this.currency())
      .pipe(filter((x): x is MaintenanceRequest => !!x), takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.done('Saved.'));
  }

  protected assign(r: MaintenanceRequest): void {
    openAssign(this.dialog, r)
      .pipe(filter((x): x is MaintenanceRequest => !!x), takeUntilDestroyed(this.destroyRef))
      .subscribe((x) => this.done(`${x.requestNumber} assigned to ${x.assignedTo?.name ?? 'the chosen person'}.`));
  }

  protected changeStatus(r: MaintenanceRequest): void {
    openStatus(this.dialog, r, this.role(), this.currency())
      .pipe(filter((x): x is MaintenanceRequest => !!x), takeUntilDestroyed(this.destroyRef))
      .subscribe((x) => this.done(`${x.requestNumber} is now ${statusLabel(x.status).toLowerCase()}.`));
  }

  protected charge(r: MaintenanceRequest): void {
    openCharge(this.dialog, r, this.currency())
      .pipe(filter((x): x is MaintenanceRequest => !!x), takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.done('Invoice created for the tenant.'));
  }

  // The box can change the request from inside, so the list is refreshed however it was closed.
  protected open(r: MaintenanceRequest): void {
    this.dialog
      .open<MaintenanceDetailsDialog, DetailsDialogData>(MaintenanceDetailsDialog, {
        data: { request: r, role: this.role(), currency: this.currency() },
        width: '760px',
        maxWidth: '95vw',
        autoFocus: false,
      })
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.reload());
  }
}
