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
import { Subject, catchError, distinctUntilChanged, filter, of, switchMap, tap } from 'rxjs';
import { AuthService } from '../../core/auth.service';
import { messageFrom } from '../../core/errors';
import { currencyFormatter, formatDate } from '../../core/format';
import { PAYMENT_METHODS, methodLabel } from '../../core/labels';
import { Payment, PaymentResult } from '../../core/models';
import { can } from '../../core/nav';
import { SettingsService } from '../../core/settings.service';
import { PaymentDialog, PaymentDialogData } from './payment-dialog';
import { STATUS_FILTERS, endOfDay, parseListQuery, statusLabel } from './payment-form';
import { PaymentsService } from './payments.service';
import { announcePayment, openReceipt } from './payment-actions';
import { ReverseDialogData, ReversePaymentDialog } from './reverse-dialog';

@Component({
  selector: 'app-payments',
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
  templateUrl: './payments.html',
  styleUrl: './payments.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Payments {
  private readonly api = inject(PaymentsService);
  private readonly auth = inject(AuthService);
  private readonly settings = inject(SettingsService);
  private readonly dialog = inject(MatDialog);
  private readonly snack = inject(MatSnackBar);
  private readonly destroyRef = inject(DestroyRef);
  private readonly route = inject(ActivatedRoute);

  // Admins, managers and accountants record payments; reversing one is for admins and accountants.
  protected readonly canRecord = computed(() => can(this.auth.role(), 'admin', 'manager', 'accountant'));
  protected readonly canReverse = computed(() => can(this.auth.role(), 'admin', 'accountant'));
  protected readonly columns = ['receipt', 'who', 'method', 'amount', 'status', 'actions'];

  protected readonly statusFilters = STATUS_FILTERS;
  protected readonly methods = PAYMENT_METHODS;
  protected readonly formatDate = formatDate;
  protected readonly methodLabel = methodLabel;
  protected readonly statusLabel = statusLabel;

  private readonly formatter = computed(() => currencyFormatter(this.settings.currency(), { maxDecimals: 2 }));
  protected readonly money = (value: number): string => this.formatter()(value);

  // What the person asked to see. Links such as /payments?tenant=... pre-fill these.
  private readonly initial = parseListQuery((key) => this.route.snapshot.queryParamMap.get(key));
  protected readonly status = signal(this.initial.status ?? (this.initial.invoice ? '' : 'completed'));
  protected readonly method = signal('');
  protected readonly from = new FormControl('', { nonNullable: true });
  protected readonly to = new FormControl('', { nonNullable: true });
  protected readonly invoice = signal(this.initial.invoice);
  protected readonly tenant = signal(this.initial.tenant);
  protected readonly lease = signal(this.initial.lease);
  protected readonly pageIndex = signal(0);
  protected readonly pageSize = signal(10);

  // What came back
  protected readonly rows = signal<Payment[]>([]);
  protected readonly total = signal(0);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);

  // When every row belongs to one tenant or one invoice, say whose.
  protected readonly tenantName = computed(() => this.rows()[0]?.tenant.name ?? 'one tenant');
  protected readonly invoiceNumber = computed(() => this.rows()[0]?.invoice.invoiceNumber ?? 'one invoice');
  private readonly dates = signal({ from: '', to: '' });
  protected readonly hasFilters = computed(
    () =>
      this.status() !== 'completed' ||
      this.method() !== '' ||
      this.invoice() !== '' ||
      this.tenant() !== '' ||
      this.lease() !== '' ||
      this.dates().from !== '' ||
      this.dates().to !== '',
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
              status: this.status(),
              method: this.method(),
              invoice: this.invoice(),
              tenant: this.tenant(),
              lease: this.lease(),
              from: this.dates().from,
              to: endOfDay(this.dates().to),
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

    for (const control of [this.from, this.to]) {
      control.valueChanges.pipe(distinctUntilChanged(), takeUntilDestroyed()).subscribe(() => {
        this.dates.set({ from: this.from.value, to: this.to.value });
        this.pageIndex.set(0);
        this.reload();
      });
    }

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

  protected onMethod(value: string): void {
    this.method.set(value);
    this.pageIndex.set(0);
    this.reload();
  }

  protected clearTenant(): void {
    this.tenant.set('');
    this.pageIndex.set(0);
    this.reload();
  }

  protected clearInvoice(): void {
    this.invoice.set('');
    this.pageIndex.set(0);
    this.reload();
  }

  protected clearLease(): void {
    this.lease.set('');
    this.pageIndex.set(0);
    this.reload();
  }

  protected onPage(event: PageEvent): void {
    this.pageIndex.set(event.pageIndex);
    this.pageSize.set(event.pageSize);
    this.reload();
  }

  protected clearFilters(): void {
    this.from.setValue('', { emitEvent: false });
    this.to.setValue('', { emitEvent: false });
    this.dates.set({ from: '', to: '' });
    this.status.set('completed');
    this.method.set('');
    this.invoice.set('');
    this.tenant.set('');
    this.lease.set('');
    this.pageIndex.set(0);
    this.reload();
  }

  private currency(): string {
    return this.settings.currency() ?? 'USD';
  }

  protected record(): void {
    this.dialog
      .open<PaymentDialog, PaymentDialogData, PaymentResult>(PaymentDialog, {
        data: { invoice: null, currency: this.currency() },
        width: '640px',
        maxWidth: '95vw',
        autoFocus: 'first-tabbable',
      })
      .afterClosed()
      .pipe(filter((result): result is PaymentResult => !!result), takeUntilDestroyed(this.destroyRef))
      .subscribe((result) => {
        announcePayment(this.snack, this.dialog, result, this.currency());
        this.reload();
      });
  }

  protected receipt(paymentId: string): void {
    openReceipt(this.dialog, paymentId, this.currency());
  }

  protected reverse(payment: Payment): void {
    this.dialog
      .open<ReversePaymentDialog, ReverseDialogData, PaymentResult>(ReversePaymentDialog, {
        data: { payment, currency: this.currency() },
        width: '520px',
        maxWidth: '95vw',
        autoFocus: 'first-tabbable',
      })
      .afterClosed()
      .pipe(filter((result): result is PaymentResult => !!result), takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.snack.open('Payment reversed. The invoice owes that amount again.', 'OK', { duration: 6000 });
        this.reload();
      });
  }
}
