import type { Invoice, InvoiceInput, InvoiceStatus, InvoiceType, GenerateResult, LeaseStatus, LineItem, LineItemType } from '../../core/models';
import { daysUntil, shiftDays, todayIso } from '../../core/dates';
import { formatDate, plural } from '../../core/format';

// ---- names ----
export const STATUS_FILTERS: ReadonlyArray<{ value: string; label: string }> = [
  { value: 'overdue', label: 'Overdue' },
  { value: 'open', label: 'Open (unpaid)' },
  { value: 'partially_paid', label: 'Partly paid' },
  { value: 'paid', label: 'Paid' },
  { value: 'void', label: 'Cancelled' },
];

const STATUS_LABELS: Record<InvoiceStatus, string> = {
  open: 'Unpaid',
  partially_paid: 'Partly paid',
  paid: 'Paid',
  void: 'Cancelled',
};
export const statusLabel = (status: InvoiceStatus): string => STATUS_LABELS[status] ?? status;

export const TYPE_FILTERS: ReadonlyArray<{ value: InvoiceType; label: string }> = [
  { value: 'rent', label: 'Rent' },
  { value: 'deposit', label: 'Deposit' },
  { value: 'adhoc', label: 'Other charge' },
];
export const typeLabel = (type: InvoiceType): string => TYPE_FILTERS.find((t) => t.value === type)?.label ?? type;

export const LINE_TYPES: ReadonlyArray<{ value: LineItemType; label: string }> = [
  { value: 'other', label: 'Other' },
  { value: 'utility', label: 'Utility' },
  { value: 'maintenance', label: 'Maintenance' },
  { value: 'late_fee', label: 'Late fee' },
  { value: 'rent', label: 'Rent' },
  { value: 'deposit', label: 'Deposit' },
  { value: 'discount', label: 'Discount' },
];
export const lineTypeLabel = (type: LineItemType): string => LINE_TYPES.find((t) => t.value === type)?.label ?? type;

// ---- the form ----
export interface InvoiceLineForm {
  description: string;
  type: LineItemType;
  amount: number | null; // always entered as a positive number, even for a discount
}

export interface InvoiceFormValue {
  lease: string;
  dueDate: string;
  periodStart: string;
  periodEnd: string;
  notes: string;
  lines: InvoiceLineForm[];
}

const roundMoney = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

// A discount is stored as a negative amount, but people type it as a normal positive number.
export const lineAmountForPayload = (type: LineItemType, amount: number): number =>
  roundMoney(type === 'discount' ? -Math.abs(amount) : Math.abs(amount));
export const lineAmountForForm = (line: Pick<LineItem, 'amount'>): number => Math.abs(line.amount);

// The invoice total as the form currently reads (discounts take away).
export function lineTotal(lines: ReadonlyArray<{ type: LineItemType; amount: number | null }>): number {
  return roundMoney(lines.reduce((sum, l) => sum + (l.amount === null ? 0 : lineAmountForPayload(l.type, l.amount)), 0));
}

export const isBelowPaid = (total: number, amountPaid: number): boolean => roundMoney(total) < roundMoney(amountPaid);

export const blankLine = (): InvoiceLineForm => ({ description: '', type: 'other', amount: null });

// New charges are due in two weeks unless the person picks another date.
export const defaultDueDate = (now: Date = new Date()): string => shiftDays(todayIso(now), 14);

export function formFromInvoice(invoice: Invoice | null, defaults: { lease?: string } = {}, now: Date = new Date()): InvoiceFormValue {
  if (!invoice) {
    return {
      lease: defaults.lease ?? '',
      dueDate: defaultDueDate(now),
      periodStart: '',
      periodEnd: '',
      notes: '',
      lines: [blankLine()],
    };
  }
  return {
    lease: invoice.lease,
    dueDate: invoice.dueDate.slice(0, 10),
    periodStart: invoice.periodStart ? invoice.periodStart.slice(0, 10) : '',
    periodEnd: invoice.periodEnd ? invoice.periodEnd.slice(0, 10) : '',
    notes: invoice.notes ?? '',
    lines: invoice.lineItems.map((l) => ({ description: l.description, type: l.type, amount: lineAmountForForm(l) })),
  };
}

// Creating a charge sends the lease and, if given, the period it covers. Editing never changes those.
export function payloadFromForm(v: InvoiceFormValue, mode: 'create' | 'edit'): InvoiceInput {
  const lineItems: LineItem[] = v.lines.map((l) => ({
    description: l.description.trim(),
    type: l.type,
    amount: lineAmountForPayload(l.type, l.amount ?? 0),
  }));

  if (mode === 'edit') return { dueDate: v.dueDate, notes: v.notes.trim(), lineItems };

  const payload: InvoiceInput = { lease: v.lease, dueDate: v.dueDate, lineItems };
  if (v.periodStart) payload.periodStart = v.periodStart;
  if (v.periodEnd) payload.periodEnd = v.periodEnd;
  if (v.notes.trim()) payload.notes = v.notes.trim();
  return payload;
}

// ---- how the list words things ----
const payable = (status: InvoiceStatus): boolean => status === 'open' || status === 'partially_paid';

// "12 days overdue", "due today", "due in 3 days" (only for invoices that still need paying)
export function dueHint(invoice: Pick<Invoice, 'status' | 'dueDate'>, now: Date = new Date()): string {
  if (!payable(invoice.status)) return '';
  const days = daysUntil(invoice.dueDate, now);
  if (days < 0) return `${-days} day${-days === 1 ? '' : 's'} overdue`;
  if (days === 0) return 'due today';
  return days <= 7 ? `due in ${days} day${days === 1 ? '' : 's'}` : '';
}

export const isLate = (invoice: Pick<Invoice, 'status' | 'dueDate'>, now: Date = new Date()): boolean =>
  payable(invoice.status) && daysUntil(invoice.dueDate, now) < 0;

// "Rent 1 Nov 2026 to 30 Nov 2026", "Security deposit", "Water bill and 1 more"
export function invoiceTitle(invoice: Pick<Invoice, 'type' | 'periodStart' | 'periodEnd' | 'lineItems'>): string {
  if (invoice.type === 'rent' && invoice.periodStart && invoice.periodEnd) {
    return `Rent ${formatDate(invoice.periodStart)} to ${formatDate(invoice.periodEnd)}`;
  }
  if (invoice.type === 'deposit') return 'Security deposit';
  const first = invoice.lineItems[0]?.description ?? 'Charge';
  const more = invoice.lineItems.length - 1;
  return more > 0 ? `${first} and ${more} more` : first;
}

export function generateMessage(result: GenerateResult): string {
  if (result.created === 0) return 'No new invoices were due. Everything is up to date.';
  return `Created ${plural(result.created, 'invoice')} for ${plural(result.leases, 'active lease')}.`;
}

// ---- the lease picker for a new charge ----
export interface LeaseOption {
  id: string;
  label: string; // "Amira Khan · 12B, Palm Court"
  status: LeaseStatus;
}

// A charge can be raised on any lease that has started, including ended ones (for example a final repair bill).
export function leaseOptionText(lease: { tenant: { name: string }; unit: { unitNumber: string; property?: { name: string } }; status: LeaseStatus }): string {
  const place = [lease.unit.unitNumber, lease.unit.property?.name].filter(Boolean).join(', ');
  const ended = lease.status === 'active' ? '' : ` (${lease.status})`;
  return `${lease.tenant.name} · ${place}${ended}`;
}

// ---- links such as /invoices?overdue=true or /invoices?tenant=... ----
export interface InvoiceListQuery {
  tenant: string;
  lease: string;
  status: string; // '', 'overdue' or an invoice status
}

export function parseListQuery(get: (key: string) => string | null): InvoiceListQuery {
  const id = (v: string | null): string => (v && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v) ? v : '');
  const status = get('status');
  const validStatus = STATUS_FILTERS.some((s) => s.value === status && s.value !== 'overdue') ? (status as string) : '';
  return {
    tenant: id(get('tenant')),
    lease: id(get('lease')),
    status: get('overdue') === 'true' ? 'overdue' : validStatus,
  };
}

// The list page's "Overdue" choice is a separate switch on the API, not a status.
export function statusParams(status: string): { status?: string; overdue?: string } {
  if (status === 'overdue') return { overdue: 'true' };
  return status ? { status } : {};
}
