import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Attachments } from '../../shared/attachments/attachments';
import { MatTabsModule } from '@angular/material/tabs';
import { Observable } from 'rxjs';
import { AuthService } from '../../core/auth.service';
import { messageFrom } from '../../core/errors';
import { currencyFormatter, formatDate } from '../../core/format';
import { methodLabel } from '../../core/labels';
import { Invoice, Lease, MaintenanceRequest, Payment } from '../../core/models';
import { SettingsService } from '../../core/settings.service';
import { InvoiceDetailsDialog, InvoiceDetailsData } from '../invoices/invoice-details-dialog';
import { invoiceTitle, statusLabel as invoiceStatusLabel } from '../invoices/invoice-form';
import { perText } from '../../core/rent';
import { frequencyLabel, statusLabel as leaseStatusLabel } from '../leases/lease-form';
import { categoryLabel } from '../maintenance/maintenance-form';
import { openReceipt } from '../payments/payment-actions';
import { NewRequestDialog, NewRequestDialogData } from './new-request-dialog';
import { activeLeases, dueText, homeName, leaseEndText, requestStatusLabel, summarize } from './portal-form';
import { PortalService } from './portal.service';
import { PortalRequestDialog, PortalRequestDialogData } from './request-dialog';

// "My home": a tenant's own lease, bills, payments and repair requests.
@Component({
  selector: 'app-portal',
  imports: [MatButtonModule, MatCardModule, MatIconModule, MatProgressBarModule, MatTabsModule, Attachments],
  templateUrl: './portal.html',
  styleUrl: './portal.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Portal {
  private readonly api = inject(PortalService);
  private readonly auth = inject(AuthService);
  private readonly settings = inject(SettingsService);
  private readonly dialog = inject(MatDialog);
  private readonly snack = inject(MatSnackBar);

  protected readonly name = computed(() => this.auth.user()?.name ?? '');
  protected readonly company = computed(() => this.settings.companyName() ?? '');
  private readonly formatter = computed(() => currencyFormatter(this.settings.currency(), { maxDecimals: 2 }));
  protected readonly money = (value: number): string => this.formatter()(value);

  protected readonly formatDate = formatDate;
  protected readonly methodLabel = methodLabel;
  protected readonly invoiceTitle = invoiceTitle;
  protected readonly invoiceStatusLabel = invoiceStatusLabel;
  protected readonly leaseStatusLabel = leaseStatusLabel;
  protected readonly frequencyLabel = frequencyLabel;
  protected readonly perText = perText;
  protected readonly requestStatusLabel = requestStatusLabel;
  protected readonly categoryLabel = categoryLabel;
  protected readonly homeName = homeName;
  protected readonly leaseEndText = (l: Lease): string => leaseEndText(l);
  protected readonly dueText = (iso: string): string => dueText(iso);

  protected readonly leases = signal<Lease[]>([]);
  protected readonly invoices = signal<Invoice[]>([]);
  protected readonly payments = signal<Payment[]>([]);
  protected readonly requests = signal<MaintenanceRequest[]>([]);

  // Each part loads on its own, so one failing does not blank the others.
  protected readonly loading = signal(0);
  protected readonly errors = signal<Record<string, string>>({});

  protected readonly active = computed(() => activeLeases(this.leases()));
  protected readonly balance = computed(() => summarize(this.invoices()));
  protected readonly openRequests = computed(() =>
    this.requests().filter((r) => !['closed', 'cancelled'].includes(r.status)).length,
  );

  constructor() {
    this.settings.load();
    this.loadAll();
  }

  private fetch<T>(key: string, source: () => Observable<T>, set: (v: T) => void): void {
    this.loading.update((n) => n + 1);
    source().subscribe({
      next: (value) => {
        set(value);
        this.errors.update(({ [key]: _gone, ...rest }) => rest);
        this.loading.update((n) => n - 1);
      },
      error: (err: unknown) => {
        this.errors.update((e) => ({ ...e, [key]: messageFrom(err) }));
        this.loading.update((n) => n - 1);
      },
    });
  }

  protected loadAll(): void {
    this.fetch('leases', () => this.api.leases(), (v) => this.leases.set(v));
    this.fetch('invoices', () => this.api.invoices(), (v) => this.invoices.set(v));
    this.fetch('payments', () => this.api.payments(), (v) => this.payments.set(v));
    this.fetch('requests', () => this.api.requests(), (v) => this.requests.set(v));
  }

  private currency(): string {
    return this.settings.currency() ?? 'USD';
  }

  protected openInvoice(invoice: Invoice): void {
    this.dialog.open<InvoiceDetailsDialog, InvoiceDetailsData>(InvoiceDetailsDialog, {
      data: { invoice, currency: this.currency() },
      width: '560px',
      maxWidth: '95vw',
    });
  }

  protected receipt(payment: Payment): void {
    openReceipt(this.dialog, payment.id, this.currency());
  }

  protected newRequest(): void {
    this.dialog
      .open<NewRequestDialog, NewRequestDialogData, MaintenanceRequest>(NewRequestDialog, {
        data: { leases: this.active() },
        width: '600px',
        maxWidth: '95vw',
        autoFocus: 'first-tabbable',
      })
      .afterClosed()
      .subscribe((created) => {
        if (!created) return;
        this.snack.open(`Request ${created.requestNumber} sent. We will update you here.`, 'OK', { duration: 6000 });
        this.fetch('requests', () => this.api.requests(), (v) => this.requests.set(v));
      });
  }

  protected openRequest(request: MaintenanceRequest): void {
    this.dialog
      .open<PortalRequestDialog, PortalRequestDialogData>(PortalRequestDialog, {
        data: { request },
        width: '640px',
        maxWidth: '95vw',
        autoFocus: false,
      })
      .afterClosed()
      .subscribe(() => this.fetch('requests', () => this.api.requests(), (v) => this.requests.set(v)));
  }
}
