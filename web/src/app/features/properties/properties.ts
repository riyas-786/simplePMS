import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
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
import { Property } from '../../core/models';
import { can } from '../../core/nav';
import { confirm } from '../../shared/confirm-dialog';
import { PROPERTY_TYPES, addressSummary, typeLabel } from './property-form';
import { PropertyDialog, PropertyDialogData } from './property-dialog';
import { PropertiesService } from './properties.service';

@Component({
  selector: 'app-properties',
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
  templateUrl: './properties.html',
  styleUrl: './properties.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Properties {
  private readonly api = inject(PropertiesService);
  private readonly auth = inject(AuthService);
  private readonly dialog = inject(MatDialog);
  private readonly snack = inject(MatSnackBar);
  private readonly destroyRef = inject(DestroyRef);

  // Admins and managers change things; accountants and maintenance staff can only look.
  protected readonly canEdit = computed(() => can(this.auth.role(), 'admin', 'manager'));
  protected readonly canDelete = computed(() => can(this.auth.role(), 'admin'));
  // Everyone gets the actions menu: it holds "View units" besides the editing actions.
  protected readonly columns = ['name', 'units', 'type', 'manager', 'status', 'actions'];

  protected readonly types = PROPERTY_TYPES;
  protected readonly typeLabel = typeLabel;
  protected readonly addressSummary = addressSummary;

  // What the person asked to see
  protected readonly search = new FormControl('', { nonNullable: true });
  protected readonly query = signal('');
  protected readonly type = signal('');
  protected readonly status = signal('true'); // 'true' = active only, 'false' = inactive only, '' = all
  protected readonly pageIndex = signal(0);
  protected readonly pageSize = signal(10);

  // What came back
  protected readonly rows = signal<Property[]>([]);
  protected readonly total = signal(0);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly hasFilters = computed(() => this.query() !== '' || this.type() !== '' || this.status() !== 'true');

  private readonly refresh$ = new Subject<void>();

  constructor() {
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
              type: this.type(),
              isActive: this.status(),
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

  protected reload(): void {
    this.refresh$.next();
  }

  protected onType(value: string): void {
    this.type.set(value);
    this.pageIndex.set(0);
    this.reload();
  }

  protected onStatus(value: string): void {
    this.status.set(value);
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
    this.type.set('');
    this.status.set('true');
    this.pageIndex.set(0);
    this.reload();
  }

  protected add(): void {
    this.openDialog(null, 'Property added');
  }

  protected edit(property: Property): void {
    this.openDialog(property, 'Changes saved');
  }

  private openDialog(property: Property | null, doneMessage: string): void {
    this.dialog
      .open<PropertyDialog, PropertyDialogData, Property>(PropertyDialog, {
        data: { property },
        width: '680px',
        maxWidth: '95vw',
        autoFocus: 'first-tabbable',
      })
      .afterClosed()
      .pipe(filter((saved): saved is Property => !!saved), takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.snack.open(doneMessage, 'OK', { duration: 4000 });
        this.reload();
      });
  }

  protected toggleActive(property: Property): void {
    const makeActive = !property.isActive;
    this.api
      .update(property.id, { isActive: makeActive })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.snack.open(makeActive ? 'Property activated' : 'Property deactivated', 'OK', { duration: 4000 });
          this.reload();
        },
        error: (err: unknown) => this.snack.open(messageFrom(err), 'OK', { duration: 8000 }),
      });
  }

  protected remove(property: Property): void {
    confirm(this.dialog, {
      title: 'Delete this property?',
      message:
        `"${property.name}" will be deleted for good.\n\n` +
        'A property that has units or maintenance history cannot be deleted. Deactivate it instead.',
      confirmLabel: 'Delete',
      danger: true,
    })
      .pipe(
        filter((yes) => yes),
        switchMap(() => this.api.remove(property.id)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: () => {
          this.snack.open('Property deleted', 'OK', { duration: 4000 });
          this.reload();
        },
        // For example "Cannot delete a property that still has units. Deactivate it instead."
        error: (err: unknown) => this.snack.open(messageFrom(err), 'OK', { duration: 9000 }),
      });
  }
}
