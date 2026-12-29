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
import { currencyFormatter } from '../../core/format';
import { SettingsService } from '../../core/settings.service';
import { messageFrom } from '../../core/errors';
import { Tenant } from '../../core/models';
import { can } from '../../core/nav';
import { confirm } from '../../shared/confirm-dialog';
import { PortalLoginDialog, PortalLoginDialogData } from './portal-login-dialog';
import { TenantDialog, TenantDialogData } from './tenant-dialog';
import { contactLine, idSummary, leasePlace, leaseUntil } from './tenant-form';
import { TenantsService } from './tenants.service';

@Component({
  selector: 'app-tenants',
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
  templateUrl: './tenants.html',
  styleUrl: './tenants.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Tenants {
  private readonly api = inject(TenantsService);
  private readonly auth = inject(AuthService);
  private readonly dialog = inject(MatDialog);
  private readonly snack = inject(MatSnackBar);
  private readonly destroyRef = inject(DestroyRef);
  private readonly settings = inject(SettingsService);
  private readonly formatter = computed(() => currencyFormatter(this.settings.currency(), { maxDecimals: 2 }));
  protected readonly money = (value: number): string => this.formatter()(value);

  // Admins and managers change tenants, only admins delete them or manage portal logins (that needs the users API),
  // and accountants can only look.
  protected readonly canEdit = computed(() => can(this.auth.role(), 'admin', 'manager'));
  protected readonly canDelete = computed(() => can(this.auth.role(), 'admin'));
  protected readonly canPortal = computed(() => can(this.auth.role(), 'admin'));
  // Everyone gets the actions menu: it holds "View leases" besides the editing actions.
  protected readonly columns = ['name', 'id', 'lease', 'outstanding', 'overdue', 'status', 'actions'];

  protected readonly contactLine = contactLine;
  protected readonly idSummary = idSummary;
  protected readonly leasePlace = leasePlace;
  protected readonly leaseUntil = leaseUntil;

  // What the person asked to see
  protected readonly search = new FormControl('', { nonNullable: true });
  protected readonly query = signal('');
  protected readonly status = signal('true'); // 'true' = active only, 'false' = former tenants, '' = all
  protected readonly pageIndex = signal(0);
  protected readonly pageSize = signal(10);

  // What came back
  protected readonly rows = signal<Tenant[]>([]);
  protected readonly total = signal(0);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly hasFilters = computed(() => this.query() !== '' || this.status() !== 'true');

  private readonly refresh$ = new Subject<void>();

  constructor() {
    this.settings.load();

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
    this.status.set('true');
    this.pageIndex.set(0);
    this.reload();
  }

  protected add(): void {
    this.openDialog(null, 'Tenant added');
  }

  protected edit(tenant: Tenant): void {
    this.openDialog(tenant, 'Changes saved');
  }

  private openDialog(tenant: Tenant | null, doneMessage: string): void {
    this.dialog
      .open<TenantDialog, TenantDialogData, Tenant>(TenantDialog, {
        data: { tenant },
        width: '680px',
        maxWidth: '95vw',
        autoFocus: 'first-tabbable',
      })
      .afterClosed()
      .pipe(filter((saved): saved is Tenant => !!saved), takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.snack.open(doneMessage, 'OK', { duration: 4000 });
        this.reload();
      });
  }

  protected toggleActive(tenant: Tenant): void {
    const makeActive = !tenant.isActive;
    this.api
      .update(tenant.id, { isActive: makeActive })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.snack.open(makeActive ? 'Tenant activated' : 'Tenant marked as former tenant', 'OK', { duration: 4000 });
          this.reload();
        },
        // For example "Tenant has an active lease. Terminate it before deactivating the tenant."
        error: (err: unknown) => this.snack.open(messageFrom(err), 'OK', { duration: 9000 }),
      });
  }

  protected createPortalLogin(tenant: Tenant): void {
    this.dialog
      .open<PortalLoginDialog, PortalLoginDialogData, boolean>(PortalLoginDialog, {
        data: { tenant },
        width: '460px',
        maxWidth: '95vw',
        autoFocus: 'first-tabbable',
      })
      .afterClosed()
      .pipe(filter((done) => done === true), takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.snack.open(`Portal login created for ${tenant.name}`, 'OK', { duration: 5000 });
        this.reload();
      });
  }

  // Switches the login off first (so nobody keeps access if the second step fails), then unlinks it.
  protected removePortalLogin(tenant: Tenant): void {
    confirm(this.dialog, {
      title: 'Remove portal login?',
      message:
        `${tenant.name} will no longer be able to sign in.\n\n` +
        'The login account is switched off. To give access again later, create a new login with a different email.',
      confirmLabel: 'Remove login',
      danger: true,
    })
      .pipe(
        filter((yes) => yes),
        switchMap(() => (tenant.user ? this.api.deactivateUser(tenant.user) : of(undefined))),
        switchMap(() => this.api.update(tenant.id, { user: null })),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: () => {
          this.snack.open('Portal login removed', 'OK', { duration: 4000 });
          this.reload();
        },
        error: (err: unknown) => this.snack.open(messageFrom(err), 'OK', { duration: 9000 }),
      });
  }

  protected remove(tenant: Tenant): void {
    confirm(this.dialog, {
      title: 'Delete this tenant?',
      message:
        `${tenant.name} will be deleted for good.\n\n` +
        'A tenant who has had a lease or maintenance request cannot be deleted. Mark them as a former tenant instead.',
      confirmLabel: 'Delete',
      danger: true,
    })
      .pipe(
        filter((yes) => yes),
        switchMap(() => this.api.remove(tenant.id)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: () => {
          this.snack.open('Tenant deleted', 'OK', { duration: 4000 });
          this.reload();
        },
        error: (err: unknown) => this.snack.open(messageFrom(err), 'OK', { duration: 9000 }),
      });
  }
}
