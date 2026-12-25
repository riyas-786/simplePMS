import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { PaymentResult } from '../../core/models';
import { ReceiptDialog, ReceiptDialogData } from './receipt-dialog';

export function openReceipt(dialog: MatDialog, paymentId: string, currency: string): void {
  dialog.open<ReceiptDialog, ReceiptDialogData>(ReceiptDialog, {
    data: { paymentId, currency },
    width: '520px',
    maxWidth: '95vw',
  });
}

// "Payment recorded. Receipt REC-2026-00012." with a button that opens the receipt.
export function announcePayment(snack: MatSnackBar, dialog: MatDialog, result: PaymentResult, currency: string): void {
  snack
    .open(`Payment recorded. Receipt ${result.payment.receiptNumber}.`, 'Show receipt', { duration: 12000 })
    .onAction()
    .subscribe(() => openReceipt(dialog, result.payment.id, currency));
}
