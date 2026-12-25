import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatCardModule } from '@angular/material/card';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSnackBar } from '@angular/material/snack-bar';
import { filter } from 'rxjs';
import { messageFrom } from '../../core/errors';
import { DataHealth, ImportKind, ImportReport } from '../../core/models';
import { confirm } from '../../shared/confirm-dialog';
import { saveFile } from '../reports/reports.service';
import { KIND_OPTIONS, canImport, checkFile, cleanText, groupByRow, kindLabel, levelIcon, reportHeadline, templateFileName } from './import-form';
import { ImportApi } from './import.service';

// Bring in existing records from a spreadsheet: download a template, fill it in, check it, then import.
@Component({
  selector: 'app-import-data',
  imports: [MatButtonModule, MatButtonToggleModule, MatCardModule, MatIconModule, MatProgressBarModule],
  templateUrl: './import.html',
  styleUrl: './import.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ImportData {
  private readonly api = inject(ImportApi);
  private readonly dialog = inject(MatDialog);
  private readonly snack = inject(MatSnackBar);

  protected readonly kinds = KIND_OPTIONS;
  protected readonly levelIcon = levelIcon;
  protected readonly kind = signal<ImportKind>('properties');
  protected readonly blurb = computed(() => KIND_OPTIONS.find((k) => k.kind === this.kind())?.blurb ?? '');

  protected readonly fileName = signal<string | null>(null);
  private readonly text = signal<string | null>(null);
  protected readonly report = signal<ImportReport | null>(null);
  protected readonly problem = signal<string | null>(null);
  protected readonly busy = signal<'template' | 'check' | 'import' | null>(null);
  protected readonly headline = computed(() => (this.report() ? reportHeadline(this.report() as ImportReport) : ''));
  protected readonly errorRows = computed(() => groupByRow(this.report()?.errors ?? []));
  protected readonly skippedRows = computed(() => groupByRow(this.report()?.skipped ?? []));
  protected readonly ready = computed(() => canImport(this.report()));
  protected readonly previewColumns = computed(() => Object.keys(this.report()?.preview[0] ?? {}).filter((c) => c !== 'row'));

  protected readonly health = signal<DataHealth | null>(null);
  protected readonly healthBusy = signal(false);
  protected readonly healthError = signal<string | null>(null);

  protected pickKind(kind: ImportKind): void {
    if (this.busy()) return;
    this.kind.set(kind);
    this.clear();
  }

  private clear(): void {
    this.fileName.set(null);
    this.text.set(null);
    this.report.set(null);
    this.problem.set(null);
  }

  protected downloadTemplate(): void {
    this.busy.set('template');
    this.api.template(this.kind()).subscribe({
      next: (t) => {
        saveFile({ blob: new Blob([t.csv], { type: 'text/csv' }), filename: templateFileName(t.kind) });
        this.busy.set(null);
      },
      error: (err: unknown) => {
        this.busy.set(null);
        this.problem.set(messageFrom(err));
      },
    });
  }

  protected async onPick(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    this.clear();
    const bad = checkFile(file);
    if (bad) {
      this.problem.set(bad);
      return;
    }
    this.fileName.set(file.name);
    this.text.set(cleanText(await file.text()));
    this.check();
  }

  protected check(): void {
    const text = this.text();
    if (!text || this.busy()) return;
    this.busy.set('check');
    this.problem.set(null);
    this.api.check(this.kind(), text).subscribe({
      next: (r) => {
        this.report.set(r);
        this.busy.set(null);
      },
      error: (err: unknown) => {
        this.report.set(null);
        this.problem.set(messageFrom(err));
        this.busy.set(null);
      },
    });
  }

  protected doImport(): void {
    const text = this.text();
    const report = this.report();
    if (!text || !report || !this.ready() || this.busy()) return;
    confirm(this.dialog, {
      title: `Import ${report.willCreate} ${kindLabel(report.kind).toLowerCase()}?`,
      message: 'They will be added to simplePMS now. Make a backup first (Settings, Backups) if you have not done so today.',
      confirmLabel: 'Import',
    })
      .pipe(filter(Boolean))
      .subscribe(() => {
        this.busy.set('import');
        this.api.run(this.kind(), text).subscribe({
          next: (r) => {
            this.busy.set(null);
            this.snack.open(`${r.created} added${r.skipped ? `, ${r.skipped} skipped` : ''}.`, 'OK', { duration: 6000 });
            this.clear();
            this.runHealth();
            const next = KIND_OPTIONS.find((k) => k.step === (KIND_OPTIONS.find((o) => o.kind === r.kind)?.step ?? 0) + 1);
            if (next) this.kind.set(next.kind);
          },
          error: (err: unknown) => {
            this.busy.set(null);
            this.problem.set(messageFrom(err));
          },
        });
      });
  }

  protected runHealth(): void {
    this.healthBusy.set(true);
    this.healthError.set(null);
    this.api.health().subscribe({
      next: (h) => {
        this.health.set(h);
        this.healthBusy.set(false);
      },
      error: (err: unknown) => {
        this.healthError.set(messageFrom(err));
        this.healthBusy.set(false);
      },
    });
  }
}
