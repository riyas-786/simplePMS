import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatPaginatorModule, PageEvent } from '@angular/material/paginator';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatTableModule } from '@angular/material/table';
import { Subject, catchError, filter, of, switchMap, tap } from 'rxjs';
import { AuthService } from '../../core/auth.service';
import { messageFrom } from '../../core/errors';
import { currencyFormatter } from '../../core/format';
import { Lease } from '../../core/models';
import { can } from '../../core/nav';
import { SettingsService } from '../../core/settings.service';
import { confirm } from '../../shared/confirm-dialog';
import { LeaseDetailsDialog, DetailsDialogData } from './details-dialog';
import { LeaseDialog, LeaseDialogData } from './lease-dialog';
import { perText } from '../../core/rent';
import { LEASE_STATUSES, endHint, frequencyLabel, isEndingSoon, parseListQuery, periodLabel, statusLabel } from './lease-form';
import { RenewDialog, RenewDialogData } from './renew-dialog';
import { TerminateDialog, TerminateDialogData } from './terminate-dialog';
import { LeasesService } from './leases.service';

@Component({
  selector: 'app-leases',
  imports: [
    RouterLink,
    MatTableModule,
    MatPaginatorModule,
    MatFormFieldModule,
    MatSelectModule,
    MatButtonModule,
    MatIconModule,
    MatMenuModule,
    MatProgressBarModule,
  ],
  templateUrl: './leases.html',
  styleUrl: './leases.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Leases {
  private readonly api = inject(LeasesService);
  private readonly auth = inject(AuthService);
  private readonly settings = inject(SettingsService);
  private readonly dialog = inject(MatDialog);
  private readonly snack = inject(MatSnackBar);
  private readonly destroyRef = inject(DestroyRef);
  private readonly route = inject(ActivatedRoute);

  // Admins and managers change leases; accountants can look at them and their details.
  protected readonly canEdit = computed(() => can(this.auth.role(), 'admin', 'manager'));
  protected readonly columns = ['unit', 'tenant', 'period', 'rent', 'status', 'actions'];

  protected readonly statuses = LEASE_STATUSES;
  protected readonly statusLabel = statusLabel;
  protected readonly frequencyLabel = frequencyLabel;
  protected readonly perText = perText;
  protected readonly periodLabel = periodLabel;
  protected readonly endHint = (lease: Lease): string => endHint(lease);
  protected readonly endingSoon = (lease: Lease): boolean => isEndingSoon(lease);

  private readonly formatter = computed(() => currencyFormatter(this.settings.currency(), { maxDecimals: 2 }));
  protected readonly money = (value: number): string => this.formatter()(value);

  // What the person asked to see. Links such as /leases?expiringInDays=30 or /leases?tenant=... pre-fill these.
  private readonly initial = parseListQuery((key) => this.route.snapshot.queryParamMap.get(key));
  protected readonly status = signal(this.initial.status);
  protected readonly expiring = signal(this.initial.expiring);
  protected readonly tenant = signal(this.initial.tenant);
  protected readonly unit = signal(this.initial.unit);
  protected readonly pageIndex = signal(0);
  protected readonly pageSize = signal(10);

  // What came back
  protected readonly rows = signal<Lease[]>([]);
  protected readonly total = signal(0);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);

  // When every row belongs to one tenant or one unit, say whose.
  protected readonly tenantName = computed(() => this.rows()[0]?.tenant.name ?? 'one tenant');
  protected readonly unitName = computed(() => {
    const first = this.rows()[0];
    return first ? `unit ${first.unit.unitNumber}` : 'one unit';
  });
  protected readonly hasFilters = computed(
    () => this.status() !== '' || this.expiring() !== '' || this.tenant() !== '' || this.unit() !== '',
  );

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
              tenant: this.tenant(),
              unit: this.unit(),
              // "ending within N days" always means active leases, so the status filter is not sent with it
              status: this.expiring() ? '' : this.status(),
              expiringInDays: this.expiring(),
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

  protected onExpiring(value: string): void {
    this.expiring.set(value);
    this.pageIndex.set(0);
    this.reload();
  }

  protected clearTenant(): void {
    this.tenant.set('');
    this.pageIndex.set(0);
    this.reload();
  }

  protected clearUnit(): void {
    this.unit.set('');
    this.pageIndex.set(0);
    this.reload();
  }

  protected onPage(event: PageEvent): void {
    this.pageIndex.set(event.pageIndex);
    this.pageSize.set(event.pageSize);
    this.reload();
  }

  protected clearFilters(): void {
    this.status.set('');
    this.expiring.set('');
    this.tenant.set('');
    this.unit.set('');
    this.pageIndex.set(0);
    this.reload();
  }

  private currency(): string {
    return this.settings.currency() ?? 'USD';
  }

  protected add(): void {
    this.openLeaseDialog(null, 'Draft lease created. Activate it when the tenant moves in.');
  }

  protected edit(lease: Lease): void {
    this.openLeaseDialog(lease, 'Changes saved');
  }

  private openLeaseDialog(lease: Lease | null, doneMessage: string): void {
    this.dialog
      .open<LeaseDialog, LeaseDialogData, Lease>(LeaseDialog, {
        data: { lease, defaults: { unit: this.unit(), tenant: this.tenant() }, currency: this.currency() },
        width: '680px',
        maxWidth: '95vw',
        autoFocus: 'first-tabbable',
      })
      .afterClosed()
      .pipe(filter((saved): saved is Lease => !!saved), takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.done(doneMessage));
  }

  protected details(lease: Lease): void {
    this.dialog.open<LeaseDetailsDialog, DetailsDialogData>(LeaseDetailsDialog, {
      data: { lease, currency: this.currency() },
      width: '560px',
      maxWidth: '95vw',
    });
  }

  protected activate(lease: Lease): void {
    confirm(this.dialog, {
      title: 'Activate this lease?',
      message:
        `${lease.tenant.name} moves into unit ${lease.unit.unitNumber}.\n\n` +
        'The unit becomes occupied, and the deposit invoice and the first rent invoices are created now.',
      confirmLabel: 'Activate',
    })
      .pipe(
        filter((yes) => yes),
        switchMap(() => this.api.activate(lease.id)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: () => this.done('Lease activated. The first invoices were created.'),
        // For example "Unit must be vacant to activate a lease (currently occupied)"
        error: (err: unknown) => this.snack.open(messageFrom(err), 'OK', { duration: 9000 }),
      });
  }

  protected renew(lease: Lease): void {
    this.dialog
      .open<RenewDialog, RenewDialogData, Lease>(RenewDialog, {
        data: { lease, currency: this.currency() },
        width: '520px',
        maxWidth: '95vw',
        autoFocus: 'first-tabbable',
      })
      .afterClosed()
      .pipe(filter((renewed): renewed is Lease => !!renewed), takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.done('Lease renewed. Invoices for the new period will follow automatically.'));
  }

  protected terminate(lease: Lease): void {
    this.dialog
      .open<TerminateDialog, TerminateDialogData, Lease>(TerminateDialog, {
        data: { lease },
        width: '520px',
        maxWidth: '95vw',
        autoFocus: 'first-tabbable',
      })
      .afterClosed()
      .pipe(filter((ended): ended is Lease => !!ended), takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.done('Lease ended. The unit is now vacant.'));
  }

  protected remove(lease: Lease): void {
    confirm(this.dialog, {
      title: 'Delete this draft lease?',
      message: `The draft for ${lease.tenant.name} in unit ${lease.unit.unitNumber} will be deleted.\n\nOnly drafts can be deleted. An active lease is ended instead.`,
      confirmLabel: 'Delete',
      danger: true,
    })
      .pipe(
        filter((yes) => yes),
        switchMap(() => this.api.remove(lease.id)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: () => this.done('Draft deleted'),
        error: (err: unknown) => this.snack.open(messageFrom(err), 'OK', { duration: 9000 }),
      });
  }

  private done(message: string): void {
    this.snack.open(message, 'OK', { duration: 5000 });
    this.reload();
  }
}
