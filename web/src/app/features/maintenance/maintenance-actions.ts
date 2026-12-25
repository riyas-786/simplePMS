import { MatDialog } from '@angular/material/dialog';
import { Observable } from 'rxjs';
import { MaintenanceRequest, Role } from '../../core/models';
import { AssignDialog, AssignDialogData } from './assign-dialog';
import { ChargeDialog, ChargeDialogData } from './charge-dialog';
import { RequestDialog, RequestDialogData } from './request-dialog';
import { StatusDialog, StatusDialogData } from './status-dialog';

// The row actions, shared by the list and by the details box. Each returns what the dialog closed with:
// the updated request, or undefined if the person cancelled.

export const openRequestForm = (
  dialog: MatDialog,
  request: MaintenanceRequest | null,
  role: Role | null,
  currency: string,
): Observable<MaintenanceRequest | undefined> =>
  dialog
    .open<RequestDialog, RequestDialogData, MaintenanceRequest>(RequestDialog, {
      data: { request, role, currency },
      width: '680px',
      maxWidth: '95vw',
      autoFocus: 'first-tabbable',
    })
    .afterClosed();

export const openAssign = (dialog: MatDialog, request: MaintenanceRequest): Observable<MaintenanceRequest | undefined> =>
  dialog
    .open<AssignDialog, AssignDialogData, MaintenanceRequest>(AssignDialog, {
      data: { request },
      width: '520px',
      maxWidth: '95vw',
      autoFocus: 'first-tabbable',
    })
    .afterClosed();

export const openStatus = (
  dialog: MatDialog,
  request: MaintenanceRequest,
  role: Role | null,
  currency: string,
): Observable<MaintenanceRequest | undefined> =>
  dialog
    .open<StatusDialog, StatusDialogData, MaintenanceRequest>(StatusDialog, {
      data: { request, role, currency },
      width: '520px',
      maxWidth: '95vw',
      autoFocus: 'first-tabbable',
    })
    .afterClosed();

export const openCharge = (
  dialog: MatDialog,
  request: MaintenanceRequest,
  currency: string,
): Observable<MaintenanceRequest | undefined> =>
  dialog
    .open<ChargeDialog, ChargeDialogData, MaintenanceRequest>(ChargeDialog, {
      data: { request, currency },
      width: '520px',
      maxWidth: '95vw',
      autoFocus: 'first-tabbable',
    })
    .afterClosed();
