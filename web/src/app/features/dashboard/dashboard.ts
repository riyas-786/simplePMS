import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { buildBars, percentChange, share } from '../../core/chart';
import { messageFrom } from '../../core/errors';
import { currencyFormatter, plural } from '../../core/format';
import { DashboardData, IncomeMonthRow } from '../../core/models';
import { DashboardService } from './dashboard.service';

interface AttentionItem {
  icon: string;
  text: string;
  detail?: string;
  link: string;
  query: Record<string, string>;
  tone: 'warn' | 'info';
}

@Component({
  selector: 'app-dashboard',
  imports: [DatePipe, RouterLink, MatCardModule, MatButtonModule, MatIconModule, MatProgressBarModule],
  templateUrl: './dashboard.html',
  styleUrl: './dashboard.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Dashboard {
  private readonly api = inject(DashboardService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly data = signal<DashboardData | null>(null);
  protected readonly income = signal<IncomeMonthRow[] | null>(null);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly incomeFailed = signal(false);

  private readonly formatter = computed(() => currencyFormatter(this.data()?.currency));
  protected readonly money = (value: number): string => this.formatter()(value);
  protected readonly share = share;

  protected readonly bars = computed(() => {
    const rows = this.income();
    return rows ? buildBars(rows) : null;
  });

  protected readonly collectedChange = computed(() => {
    const d = this.data();
    if (!d) return '';
    const change = percentChange(d.collections.thisMonth, d.collections.lastMonth);
    if (change === null) return 'Nothing collected last month to compare with';
    return `${change > 0 ? '+' : ''}${change}% vs last month`;
  });

  // Things a manager should look at first. Only items with something to do are shown.
  protected readonly attention = computed<AttentionItem[]>(() => {
    const d = this.data();
    if (!d) return [];
    const items: AttentionItem[] = [];
    if (d.receivables.overdueInvoices > 0) {
      items.push({
        icon: 'warning',
        text: `${plural(d.receivables.overdueInvoices, 'overdue invoice')}`,
        detail: this.money(d.receivables.overdue),
        link: '/invoices',
        query: { overdue: 'true' },
        tone: 'warn',
      });
    }
    if (d.maintenance.urgent > 0) {
      items.push({
        icon: 'priority_high',
        text: `${plural(d.maintenance.urgent, 'urgent maintenance request')}`,
        link: '/maintenance',
        query: { priority: 'urgent', open: 'true' },
        tone: 'warn',
      });
    }
    if (d.maintenance.unassigned > 0) {
      items.push({
        icon: 'person_off',
        text: `${plural(d.maintenance.unassigned, 'request')} waiting to be assigned`,
        link: '/maintenance',
        query: { unassigned: 'true' },
        tone: 'info',
      });
    }
    if (d.leases.expiringIn30Days > 0) {
      items.push({
        icon: 'event',
        text: `${plural(d.leases.expiringIn30Days, 'lease')} ending within 30 days`,
        link: '/leases',
        query: { expiringInDays: '30' },
        tone: 'info',
      });
    }
    return items;
  });

  constructor() {
    this.load();
  }

  protected load(): void {
    this.loading.set(true);
    this.error.set(null);
    this.incomeFailed.set(false);

    this.api
      .dashboard()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (data) => {
          this.data.set(data);
          this.loading.set(false);
        },
        error: (err: unknown) => {
          this.error.set(messageFrom(err));
          this.loading.set(false);
        },
      });

    // Loaded separately so a slow or failed chart never blocks the headline numbers.
    this.api
      .income()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (report) => this.income.set(report.rows),
        error: () => this.incomeFailed.set(true),
      });
  }

  protected barTip(bar: { month: string; collected: number; billed: number }): string {
    return `${bar.month}: collected ${this.money(bar.collected)}, billed ${this.money(bar.billed)}`;
  }
}
