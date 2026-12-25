import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatTabsModule } from '@angular/material/tabs';
import { Observable } from 'rxjs';
import { messageFrom } from '../../core/errors';
import { currencyFormatter, formatDate } from '../../core/format';
import { methodLabel } from '../../core/labels';
import { SettingsService } from '../../core/settings.service';
import { perText } from '../../core/rent';
import { frequencyLabel } from '../leases/lease-form';
import { PropertyOption, UnitsService } from '../units/units.service';
import {
  GROUPS,
  barPercent,
  categoryRows,
  isRangeValid,
  maxOf,
  monthLabel,
  priorityRows,
  rangeParams,
  rateText,
  resolutionText,
  statusRows,
} from './reports-form';
import {
  AgingReport,
  CsvReport,
  IncomeGroup,
  IncomeReport,
  MaintenanceReport,
  OccupancyReport,
  RentRollReport,
  ReportsService,
  saveFile,
} from './reports.service';

// The loading and error state of one report.
class Load<T> {
  readonly data = signal<T | null>(null);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
}

type Tab = 'occupancy' | 'rentRoll' | 'income' | 'aging' | 'maintenance';
const TABS: Tab[] = ['occupancy', 'rentRoll', 'income', 'aging', 'maintenance'];

@Component({
  selector: 'app-reports',
  imports: [
    MatTabsModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatButtonModule,
    MatIconModule,
    MatProgressBarModule,
  ],
  templateUrl: './reports.html',
  styleUrl: './reports.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Reports {
  private readonly api = inject(ReportsService);
  private readonly unitsApi = inject(UnitsService);
  private readonly settings = inject(SettingsService);
  private readonly snack = inject(MatSnackBar);

  private readonly formatter = computed(() => currencyFormatter(this.settings.currency(), { maxDecimals: 2 }));
  protected readonly money = (value: number): string => this.formatter()(value);

  protected readonly formatDate = formatDate;
  protected readonly methodLabel = methodLabel;
  protected readonly frequencyLabel = frequencyLabel;
  protected readonly perText = perText;
  protected readonly monthLabel = monthLabel;
  protected readonly rateText = rateText;
  protected readonly resolutionText = resolutionText;
  protected readonly groups = GROUPS;
  protected readonly bar = barPercent;

  protected readonly properties = signal<PropertyOption[]>([]);

  protected readonly occupancy = new Load<OccupancyReport>();
  protected readonly rentRoll = new Load<RentRollReport>();
  protected readonly income = new Load<IncomeReport>();
  protected readonly aging = new Load<AgingReport>();
  protected readonly maintenance = new Load<MaintenanceReport>();

  // What each report is currently filtered by.
  protected readonly occupancyProperty = signal('');
  protected readonly rentRollProperty = signal('');
  protected readonly incomeFrom = signal('');
  protected readonly incomeTo = signal('');
  protected readonly incomeGroup = signal<IncomeGroup>('month');
  protected readonly maintenanceFrom = signal('');
  protected readonly maintenanceTo = signal('');

  protected readonly incomeRangeOk = computed(() => isRangeValid(this.incomeFrom(), this.incomeTo()));
  protected readonly maintenanceRangeOk = computed(() => isRangeValid(this.maintenanceFrom(), this.maintenanceTo()));

  protected readonly downloading = signal<CsvReport | null>(null);
  private readonly opened = new Set<Tab>();

  // Bars for the monthly income table.
  protected readonly incomeMax = computed(() => {
    const rows = this.income.data()?.rows ?? [];
    return maxOf(rows.flatMap((r) => [r.collected, r.billed ?? 0]));
  });
  protected readonly groupMax = computed(() => maxOf((this.income.data()?.rows ?? []).map((r) => r.collected)));
  protected readonly occupancyView = computed(() => this.occupancy.data());
  protected readonly maintenanceStatus = computed(() => statusRows(this.maintenance.data()?.byStatus ?? {}));
  protected readonly maintenanceCategory = computed(() => categoryRows(this.maintenance.data()?.byCategory ?? {}));
  protected readonly maintenancePriority = computed(() => priorityRows(this.maintenance.data()?.byPriority ?? {}));

  constructor() {
    this.settings.load();
    this.unitsApi
      .propertyOptions()
      .pipe(takeUntilDestroyed())
      .subscribe({ next: (list) => this.properties.set(list), error: () => this.properties.set([]) });
    this.show(0);
  }

  // Each report is fetched the first time its tab is opened.
  protected show(index: number): void {
    const tab = TABS[index];
    if (!tab || this.opened.has(tab)) return;
    this.opened.add(tab);
    this.reload(tab);
  }

  protected reload(tab: Tab): void {
    switch (tab) {
      case 'occupancy':
        return this.run(this.occupancy, this.api.occupancy(this.occupancyProperty()));
      case 'rentRoll':
        return this.run(this.rentRoll, this.api.rentRoll(this.rentRollProperty()));
      case 'income':
        if (!this.incomeRangeOk()) return;
        return this.run(this.income, this.api.income(rangeParams(this.incomeFrom(), this.incomeTo()), this.incomeGroup()));
      case 'aging':
        return this.run(this.aging, this.api.aging());
      case 'maintenance':
        if (!this.maintenanceRangeOk()) return;
        return this.run(this.maintenance, this.api.maintenance(rangeParams(this.maintenanceFrom(), this.maintenanceTo())));
    }
  }

  private run<T>(state: Load<T>, source: Observable<T>): void {
    state.loading.set(true);
    state.error.set(null);
    source.subscribe({
      next: (value) => {
        state.data.set(value);
        state.loading.set(false);
      },
      error: (err: unknown) => {
        state.error.set(messageFrom(err));
        state.loading.set(false);
      },
    });
  }

  protected set(target: 'occupancyProperty' | 'rentRollProperty' | 'incomeFrom' | 'incomeTo' | 'maintenanceFrom' | 'maintenanceTo', value: string, tab: Tab): void {
    this[target].set(value);
    this.reload(tab);
  }

  protected setGroup(group: IncomeGroup): void {
    this.incomeGroup.set(group);
    this.reload('income');
  }

  protected download(report: CsvReport): void {
    if (this.downloading()) return;
    const query: Record<string, string | undefined> =
      report === 'rent-roll'
        ? { property: this.rentRollProperty() }
        : report === 'income'
          ? { ...rangeParams(this.incomeFrom(), this.incomeTo()), groupBy: this.incomeGroup() }
          : {};
    this.downloading.set(report);
    this.api.csv(report, query).subscribe({
      next: (file) => {
        saveFile(file);
        this.downloading.set(null);
      },
      error: (err: unknown) => {
        this.snack.open(`The file could not be downloaded: ${messageFrom(err)}`, 'OK', { duration: 8000 });
        this.downloading.set(null);
      },
    });
  }
}
