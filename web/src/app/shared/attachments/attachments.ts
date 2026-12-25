import { ChangeDetectionStrategy, Component, DestroyRef, effect, inject, input, output, signal, untracked } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { filter } from 'rxjs';
import { messageFrom } from '../../core/errors';
import { formatDate } from '../../core/format';
import { Attachment, AttachmentOwner } from '../../core/models';
import { confirm } from '../confirm-dialog';
import { ACCEPT, MAX_BYTES, addedByText, formatSize, isImage, isPdf, planUploads } from './attachments-form';
import { AttachmentsService } from './attachments.service';

// Photos and documents attached to something: shows them, lets the right people add and remove them.
// What each person may do is decided by the server; this only shows the buttons it allows.
@Component({
  selector: 'app-attachments',
  imports: [MatButtonModule, MatIconModule, MatProgressBarModule],
  templateUrl: './attachments.html',
  styleUrl: './attachments.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Attachments {
  private readonly api = inject(AttachmentsService);
  private readonly dialog = inject(MatDialog);

  readonly ownerType = input.required<AttachmentOwner>();
  readonly owner = input.required<string>();
  readonly title = input('Photos and files');
  readonly emptyText = input('Nothing attached yet.');
  readonly changed = output<void>();

  protected readonly accept = ACCEPT;
  protected readonly maxMb = MAX_BYTES / 1024 / 1024;
  protected readonly formatSize = formatSize;
  protected readonly formatDate = formatDate;
  protected readonly addedBy = addedByText;
  protected readonly isImage = isImage;
  protected readonly isPdf = isPdf;

  protected readonly items = signal<Attachment[]>([]);
  protected readonly canUpload = signal(false);
  protected readonly maxPerOwner = signal(20);
  protected readonly loading = signal(true);
  protected readonly loadError = signal<string | null>(null);
  protected readonly problems = signal<string[]>([]);
  protected readonly progress = signal<{ done: number; total: number } | null>(null);
  protected readonly previews = signal<Record<string, string>>({}); // picture id -> address of its thumbnail
  private readonly urls = new Set<string>();

  constructor() {
    effect(() => {
      const type = this.ownerType();
      const owner = this.owner();
      untracked(() => this.load(type, owner));
    });
    inject(DestroyRef).onDestroy(() => this.urls.forEach((u) => URL.revokeObjectURL(u)));
  }

  private load(type: AttachmentOwner, owner: string): void {
    this.loading.set(true);
    this.loadError.set(null);
    this.api.list(type, owner).subscribe({
      next: (res) => {
        this.items.set(res.data);
        this.canUpload.set(res.canUpload);
        this.maxPerOwner.set(res.maxPerOwner);
        this.loading.set(false);
        res.data.filter((a) => isImage(a.mimeType) && !this.previews()[a.id]).forEach((a) => this.loadPreview(a));
      },
      error: (err: unknown) => {
        this.loadError.set(messageFrom(err));
        this.loading.set(false);
      },
    });
  }

  private loadPreview(a: Attachment): void {
    this.api.file(a.id).subscribe({
      next: (blob) => {
        const url = URL.createObjectURL(blob);
        this.urls.add(url);
        this.previews.update((p) => ({ ...p, [a.id]: url }));
      },
      error: () => undefined, // the icon stays; opening it will show the problem
    });
  }

  protected refresh(): void {
    this.load(this.ownerType(), this.owner());
  }

  protected async onPick(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const files = Array.from(input.files ?? []);
    input.value = ''; // so choosing the same file again still counts
    if (files.length === 0 || this.progress()) return;

    const plan = planUploads(files, this.items().length, this.maxPerOwner());
    this.problems.set(plan.problems);
    if (plan.accepted.length === 0) return;

    this.progress.set({ done: 0, total: plan.accepted.length });
    let sent = 0;
    for (const file of plan.accepted) {
      const result = await this.api.uploadAll([file], this.ownerType(), this.owner());
      sent += result.sent;
      if (result.problems.length) this.problems.update((p) => [...p, ...result.problems]);
      this.progress.update((p) => (p ? { ...p, done: p.done + 1 } : p));
    }
    this.progress.set(null);
    if (sent > 0) {
      this.refresh();
      this.changed.emit();
    }
  }

  // A tab opened straight from the click is not blocked by the browser, even though the file arrives a moment later.
  protected open(a: Attachment): void {
    const ready = this.previews()[a.id];
    if (ready) {
      window.open(ready, '_blank', 'noopener');
      return;
    }
    const tab = window.open('', '_blank');
    this.api.file(a.id).subscribe({
      next: (blob) => {
        const url = URL.createObjectURL(blob);
        this.urls.add(url);
        if (tab) tab.location.href = url;
        else this.saveAs(url, a.originalName); // pop-ups are blocked: save it instead
      },
      error: (err: unknown) => {
        tab?.close();
        this.problems.set([`${a.originalName} could not be opened: ${messageFrom(err, 'The file may be missing.')}`]);
      },
    });
  }

  private saveAs(url: string, name: string): void {
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    document.body.appendChild(link);
    link.click();
    link.remove();
  }

  protected remove(a: Attachment): void {
    confirm(this.dialog, {
      title: 'Remove this file?',
      message: `${a.originalName} will be deleted. This cannot be undone.`,
      confirmLabel: 'Remove',
      danger: true,
    })
      .pipe(filter(Boolean))
      .subscribe(() =>
        this.api.remove(a.id).subscribe({
          next: () => {
            this.refresh();
            this.changed.emit();
          },
          error: (err: unknown) => this.problems.set([`${a.originalName} could not be removed: ${messageFrom(err)}`]),
        }),
      );
  }

  protected dismissProblems(): void {
    this.problems.set([]);
  }
}
