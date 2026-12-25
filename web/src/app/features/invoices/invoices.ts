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
import { confirm } from '../../shared/confirm-dialog';
import { currencyFormatter, formatDate } from '../../core/format';
import { Invoice, PaymentResult } from '../../core/models';
import { can } from '../../core/nav';
import { SettingsService } from '../../core/settings.service';
import { CancelDialogData, CancelInvoiceDialog } from './cancel-dialog';
import { PaymentDialog, PaymentDialogData } from '../payments/payment-dialog';
import { announcePayment } from '../payments/payment-actions';
import { InvoiceDialog, InvoiceDialogData } from './invoice-dialog';
import { InvoiceDetailsData, InvoiceDetailsDialog } from './invoice-details-dialog';
import {
  STATUS_FILTERS,
  TYPE_FILTERS,
  dueHint,
  generateMessage,
  invoiceTitle,
  isLate,
  parseListQuery,
  statusLabel,
  statusParams,
} from './invoice-form';
import { InvoicesService } from './invoices.service';

@Component({
  selector: 'app-invoices',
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
  templateUrl: './invoices.html',
  styleUrl: './invoices.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Invoices {
  private readonly api = inject(InvoicesService);
  private readonly auth = inject(AuthService);
  private readonly settings = inject(SettingsService);
  private readonly dialog = inject(MatDialog);
  private readonly snack = inject(MatSnackBar);
  private readonly destroyRef = inject(DestroyRef);
  private readonly route = inject(ActivatedRoute);

  // Admins, managers and accountants create and edit; cancelling an invoice and creating rent invoices
  // on demand are for admins and accountants.
  protected readonly canEdit = computed(() => can(this.auth.role(), 'admin', 'manager', 'accountant'));
  protected readonly canCancel = computed(() => can(this.auth.role(), 'admin', 'accountant'));
  protected readonly columns = ['invoice', 'who', 'due', 'amount', 'status', 'actions'];

  protected readonly statusFilters = STATUS_FILTERS;
  protected readonly typeFilters = TYPE_FILTERS;
  protected readonly formatDate = formatDate;
  protected readonly invoiceTitle = invoiceTitle;
  protected readonly dueHint = (invoice: Invoice): string => dueHint(invoice);
  protected readonly late = (invoice: Invoice): boolean => isLate(invoice);

  private readonly formatter = computed(() => currencyFormatter(this.settings.currency(), { maxDecimals: 2 }));
  protected readonly money = (value: number): string => this.formatter()(value);

  // What the person asked to see. Links such as /invoices?overdue=true or /invoices?tenant=... pre-fill these.
  private readonly initial = parseListQuery((key) => this.route.snapshot.queryParamMap.get(key));
  protected readonly search = new FormControl('', { nonNullable: true });
  protected readonly dueFrom = new FormControl('', { nonNullable: true });
  protected readonly dueTo = new FormControl('', { nonNullable: true });
  protected readonly query = signal('');
  protected readonly status = signal(this.initial.status);
  protected readonly type = signal('');
  protected readonly tenant = signal(this.initial.tenant);
  protected readonly lease = signal(this.initial.lease);
  protected readonly pageIndex = signal(0);
  protected readonly pageSize = signal(10);

  // What came back
  protected readonly rows = signal<Invoice[]>([]);
  protected readonly total = signal(0);
  protected readonly loading = signal(false);
  protected readonly generating = signal(false);
  protected readonly error = signal<string | null>(null);

  // When every row belongs to one tenant or one lease, say whose.
  protected readonly tenantName = computed(() => this.rows()[0]?.tenant.name ?? 'one tenant');
  protected readonly leaseName = computed(() => {
    const first = this.rows()[0];
    return first ? `${first.tenant.name}, unit ${first.unit.unitNumber}` : 'one lease';
  });
  private readonly dates = signal({ from: '', to: '' });
  protected readonly hasFilters = computed(
    () =>
      this.query() !== '' ||
      this.status() !== '' ||
      this.type() !== '' ||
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
              search: this.query(),
              ...statusParams(this.status()),
              type: this.type(),
              tenant: this.tenant(),
              lease: this.lease(),
              dueFrom: this.dates().from,
              dueTo: this.dates().to,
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
        this.query.set(text.trim());
        this.pageIndex.set(0);
        this.reload();
      });

    for (const control of [this.dueFrom, this.dueTo]) {
      control.valueChanges.pipe(distinctUntilChanged(), takeUntilDestroyed()).subscribe(() => {
        this.dates.set({ from: this.dueFrom.value, to: this.dueTo.value });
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

  protected onType(value: string): void {
    this.type.set(value);
    this.pageIndex.set(0);
    this.reload();
  }

  protected clearTenant(): void {
    this.tenant.set('');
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
    this.search.setValue('', { emitEvent: false });
    this.dueFrom.setValue('', { emitEvent: false });
    this.dueTo.setValue('', { emitEvent: false });
    this.dates.set({ from: '', to: '' });
    this.query.set('');
    this.status.set('');
    this.type.set('');
    this.tenant.set('');
    this.lease.set('');
    this.pageIndex.set(0);
    this.reload();
  }

  protected statusText(invoice: Invoice): string {
    return this.late(invoice) ? 'Overdue' : statusLabel(invoice.status);
  }

  protected badge(invoice: Invoice): string {
    if (this.late(invoice)) return 'late';
    if (invoice.status === 'paid') return 'paid';
    if (invoice.status === 'partially_paid') return 'partial';
    if (invoice.status === 'void') return 'void';
    return 'open';
  }

  private currency(): string {
    return this.settings.currency() ?? 'USD';
  }

  protected addCharge(): void {
    this.openInvoiceDialog(null, 'Charge created');
  }

  protected edit(invoice: Invoice): void {
    this.openInvoiceDialog(invoice, 'Invoice updated');
  }

  private openInvoiceDialog(invoice: Invoice | null, doneMessage: string): void {
    this.dialog
      .open<InvoiceDialog, InvoiceDialogData, Invoice>(InvoiceDialog, {
        data: { invoice, currency: this.currency(), defaultLease: this.lease() },
        width: '760px',
        maxWidth: '95vw',
        autoFocus: 'first-tabbable',
      })
      .afterClosed()
      .pipe(filter((saved): saved is Invoice => !!saved), takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.done(doneMessage));
  }

  protected details(invoice: Invoice): void {
    this.dialog.open<InvoiceDetailsDialog, InvoiceDetailsData>(InvoiceDetailsDialog, {
      data: { invoice, currency: this.currency() },
      width: '600px',
      maxWidth: '95vw',
    });
  }

  // Opens the same dialog as the Payments screen, already pointing at this invoice with the balance filled in.
  protected recordPayment(invoice: Invoice): void {
    this.dialog
      .open<PaymentDialog, PaymentDialogData, PaymentResult>(PaymentDialog, {
        data: { invoice, currency: this.currency() },
        width: '600px',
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

  protected cancelInvoice(invoice: Invoice): void {
    this.dialog
      .open<CancelInvoiceDialog, CancelDialogData, Invoice>(CancelInvoiceDialog, {
        data: { invoice },
        width: '520px',
        maxWidth: '95vw',
        autoFocus: 'first-tabbable',
      })
      .afterClosed()
      .pipe(filter((cancelled): cancelled is Invoice => !!cancelled), takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.done('Invoice cancelled'));
  }

  protected remind(invoice: Invoice): void {
    confirm(this.dialog, {
      title: 'Email a reminder?',
      message: `${invoice.tenant.name} will get an email now about ${invoice.invoiceNumber}.`,
      confirmLabel: 'Send reminder',
    })
      .pipe(filter(Boolean), takeUntilDestroyed(this.destroyRef))
      .subscribe(() =>
        this.api.remind(invoice.id).subscribe({
          next: (r) => this.snack.open(`Reminder sent to ${r.sentTo}.`, 'OK', { duration: 5000 }),
          error: (err: unknown) => this.snack.open(messageFrom(err), 'OK', { duration: 9000 }),
        }),
      );
  }

  // Opens WhatsApp with the reminder already written; the person only has to press Send.
  // The tab is opened straight from the click (browsers allow that) and pointed at WhatsApp when the link arrives.
  protected whatsapp(invoice: Invoice): void {
    const tab = window.open('', '_blank');
    this.api.whatsapp(invoice.id).subscribe({
      next: (r) => {
        if (tab) tab.location.href = r.url;
        else this.snack.open('Your browser blocked the new tab. Allow pop-ups for this site and try again.', 'OK', { duration: 9000 });
      },
      error: (err: unknown) => {
        tab?.close();
        this.snack.open(messageFrom(err), 'OK', { duration: 9000 });
      },
    });
  }

  // Rent invoices are made automatically (when a lease starts or is renewed, and every night).
  // This makes any that are due right now, without waiting for the night.
  protected generate(): void {
    if (this.generating()) return;
    this.generating.set(true);
    this.api
      .generate()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (result) => {
          this.generating.set(false);
          this.done(generateMessage(result));
        },
        error: (err: unknown) => {
          this.generating.set(false);
          this.snack.open(messageFrom(err), 'OK', { duration: 9000 });
        },
      });
  }

  private done(message: string): void {
    this.snack.open(message, 'OK', { duration: 5000 });
    this.reload();
  }
}
