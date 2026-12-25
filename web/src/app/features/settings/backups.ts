import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSnackBar } from '@angular/material/snack-bar';
import { filter } from 'rxjs';
import { messageFrom } from '../../core/errors';
import { formatWhen } from '../../core/format';
import { BackupInfo } from '../../core/models';
import { confirm } from '../../shared/confirm-dialog';
import { formatSize } from '../../shared/attachments/attachments-form';
import { saveFile } from '../reports/reports.service';
import { contents, isStale, kindLabel } from './backups-form';
import { BackupsService } from './backups.service';

// Administrators: save a copy of everything now, see the saved copies, and download one for a USB drive.
@Component({
  selector: 'app-backups',
  imports: [MatButtonModule, MatCardModule, MatIconModule, MatProgressBarModule, MatProgressSpinnerModule],
  templateUrl: './backups.html',
  styleUrl: './backups.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Backups {
  private readonly api = inject(BackupsService);
  private readonly dialog = inject(MatDialog);
  private readonly snack = inject(MatSnackBar);

  protected readonly formatWhen = formatWhen;
  protected readonly formatSize = formatSize;
  protected readonly kindLabel = kindLabel;
  protected readonly contents = contents;

  protected readonly items = signal<BackupInfo[]>([]);
  protected readonly folder = signal('');
  protected readonly keep = signal(14);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);
  protected readonly making = signal(false);
  protected readonly busyName = signal<string | null>(null);
  protected readonly stale = computed(() => !this.loading() && !this.error() && isStale(this.items(), new Date()));

  constructor() {
    this.load();
  }

  protected load(): void {
    this.loading.set(true);
    this.error.set(null);
    this.api.list().subscribe({
      next: (res) => {
        this.items.set(res.data);
        this.folder.set(res.folder);
        this.keep.set(res.keepAutomatic);
        this.loading.set(false);
      },
      error: (err: unknown) => {
        this.error.set(messageFrom(err));
        this.loading.set(false);
      },
    });
  }

  protected backUp(): void {
    if (this.making()) return;
    this.making.set(true);
    this.error.set(null);
    this.api.create().subscribe({
      next: () => {
        this.making.set(false);
        this.snack.open('Backup saved.', 'OK', { duration: 4000 });
        this.load();
      },
      error: (err: unknown) => {
        this.making.set(false);
        this.error.set(`The backup could not be made: ${messageFrom(err)}`);
      },
    });
  }

  protected download(b: BackupInfo): void {
    this.busyName.set(b.name);
    this.api.download(b.name).subscribe({
      next: (file) => {
        saveFile(file);
        this.busyName.set(null);
      },
      error: (err: unknown) => {
        this.busyName.set(null);
        this.error.set(`The download failed: ${messageFrom(err)}`);
      },
    });
  }

  protected remove(b: BackupInfo): void {
    confirm(this.dialog, {
      title: 'Delete this backup?',
      message: `The copy from ${formatWhen(b.createdAt)} will be deleted from this computer. This cannot be undone.`,
      confirmLabel: 'Delete',
      danger: true,
    })
      .pipe(filter(Boolean))
      .subscribe(() => {
        this.busyName.set(b.name);
        this.api.remove(b.name).subscribe({
          next: () => {
            this.busyName.set(null);
            this.load();
          },
          error: (err: unknown) => {
            this.busyName.set(null);
            this.error.set(`The backup could not be deleted: ${messageFrom(err)}`);
          },
        });
      });
  }
}
