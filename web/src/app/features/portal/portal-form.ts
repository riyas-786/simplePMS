import { daysUntil } from '../../core/dates';
import { plural } from '../../core/format';
import type {
  Invoice,
  Lease,
  MaintenanceCategory,
  MaintenanceCreateInput,
  MaintenancePriority,
  MaintenanceStatus,
} from '../../core/models';

// ---- what the tenant owes ----
export interface BalanceSummary {
  due: number; // everything unpaid
  overdue: number; // the part of it that is past its due date
  overdueCount: number;
  unpaidCount: number;
  next: Pick<Invoice, 'id' | 'dueDate' | 'balance'> | null; // the unpaid invoice due soonest
}

const roundMoney = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;
const owing = (i: Pick<Invoice, 'status' | 'balance'>): boolean => (i.status === 'open' || i.status === 'partially_paid') && i.balance > 0;

export function summarize(invoices: ReadonlyArray<Pick<Invoice, 'id' | 'status' | 'balance' | 'dueDate' | 'isOverdue'>>): BalanceSummary {
  const unpaid = invoices.filter(owing);
  const overdue = unpaid.filter((i) => i.isOverdue);
  const soonest = [...unpaid].sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0] ?? null;
  return {
    due: roundMoney(unpaid.reduce((sum, i) => sum + i.balance, 0)),
    overdue: roundMoney(overdue.reduce((sum, i) => sum + i.balance, 0)),
    overdueCount: overdue.length,
    unpaidCount: unpaid.length,
    next: soonest ? { id: soonest.id, dueDate: soonest.dueDate, balance: soonest.balance } : null,
  };
}

// "Due 5 Nov" style hint for the unpaid invoice due soonest.
export function dueText(dueDate: string, now: Date = new Date()): string {
  const days = daysUntil(dueDate, now);
  if (days < 0) return `${plural(-days, 'day')} overdue`;
  if (days === 0) return 'due today';
  if (days === 1) return 'due tomorrow';
  return `due in ${plural(days, 'day')}`;
}

// ---- leases ----
export const activeLeases = <T extends Pick<Lease, 'status'>>(leases: readonly T[]): T[] =>
  leases.filter((l) => l.status === 'active');

export function leaseEndText(lease: Pick<Lease, 'status' | 'endDate'>, now: Date = new Date()): string {
  if (lease.status === 'draft') return 'Not started yet';
  if (lease.status === 'terminated') return 'Ended early';
  const days = daysUntil(lease.endDate, now);
  if (days < 0) return 'Ended';
  if (days === 0) return 'Ends today';
  return `Ends in ${plural(days, 'day')}`;
}

// ---- repair requests, as a tenant sees them ----
const STATUS_WORDS: Record<MaintenanceStatus, string> = {
  open: 'Received',
  assigned: 'Assigned',
  in_progress: 'In progress',
  on_hold: 'On hold',
  resolved: 'Fixed',
  closed: 'Closed',
  cancelled: 'Cancelled',
};
export const requestStatusLabel = (s: MaintenanceStatus): string => STATUS_WORDS[s] ?? s;

// A tenant can withdraw a request only before it is assigned, and reopen one that was marked fixed.
export const canWithdraw = (s: MaintenanceStatus): boolean => s === 'open';
export const canReopen = (s: MaintenanceStatus): boolean => s === 'resolved';
export const canComment = (s: MaintenanceStatus): boolean => s !== 'closed' && s !== 'cancelled';

export interface NewRequestForm {
  unit: string; // '' when the tenant has only one home
  title: string;
  description: string;
  category: MaintenanceCategory;
  priority: MaintenancePriority;
  permissionToEnter: boolean;
  accessNotes: string;
}

// With several active leases the server needs to know which unit the request is for.
export const needsUnitChoice = (activeCount: number): boolean => activeCount > 1;

export function requestPayload(v: NewRequestForm): MaintenanceCreateInput {
  const out: MaintenanceCreateInput = {
    title: v.title.trim(),
    description: v.description.trim(),
    category: v.category,
    priority: v.priority,
    permissionToEnter: v.permissionToEnter,
  };
  if (v.unit) out.unit = v.unit;
  if (v.accessNotes.trim()) out.accessNotes = v.accessNotes.trim();
  return out;
}

// "Palm Court · Unit 4B"
export function homeName(lease: Pick<Lease, 'unit'>): string {
  const property = lease.unit.property?.name;
  return property ? `${property} · Unit ${lease.unit.unitNumber}` : `Unit ${lease.unit.unitNumber}`;
}
