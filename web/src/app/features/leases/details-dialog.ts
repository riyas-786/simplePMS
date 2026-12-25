import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { Attachments } from '../../shared/attachments/attachments';
import { currencyFormatter, formatDate } from '../../core/format';
import { Lease } from '../../core/models';
import { perText } from '../../core/rent';
import { frequencyLabel, statusLabel } from './lease-form';

export interface DetailsDialogData {
  lease: Lease;
  currency: string;
}

@Component({
  selector: 'app-lease-details-dialog',
  imports: [MatDialogModule, MatButtonModule, Attachments],
  templateUrl: './details-dialog.html',
  styleUrl: './details-dialog.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LeaseDetailsDialog {
  protected readonly data = inject<DetailsDialogData>(MAT_DIALOG_DATA);
  protected readonly money = currencyFormatter(this.data.currency, { maxDecimals: 2 });
  protected readonly formatDate = formatDate;
  protected readonly statusLabel = statusLabel;
  protected readonly frequencyLabel = frequencyLabel;
  protected readonly perText = perText;
}
