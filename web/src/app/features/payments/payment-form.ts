import type { Invoice, Payment, PaymentInput, PaymentMethod } from '../../core/models';
import { todayIso } from '../../core/dates';
import { formatDate } from '../../core/format';

export const STATUS_FILTERS: ReadonlyArray<{ value: Payment['status']; label: string }> = [
  { value: 'completed', label: 'Received' },
  { value: 'reversed', label: 'Reversed' },
];
export const statusLabel = (status: Payment['status']): string => (status === 'completed' ? 'Received' : 'Reversed');

const roundMoney = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

// The server accepts at most two decimals (cents).
export const hasAtMostTwoDecimals = (n: number): boolean => Math.abs(n * 100 - Math.round(n * 100)) < 1e-6;

// A payment may not be more than what the invoice still owes.
export const isOverBalance = (amount: number, balance: number): boolean => roundMoney(amount) > roundMoney(balance);

// What to call the reference box, by how it was paid.
export function referenceLabel(method: PaymentMethod): string {
  switch (method) {
    case 'cheque':
      return 'Cheque number (optional)';
    case 'bank_transfer':
      return 'Transfer reference (optional)';
    case 'card':
      return 'Card approval code (optional)';
    case 'online':
      return 'Transaction ID (optional)';
    default:
      return 'Reference (optional)';
  }
}

// A "to" date has to include everything that happened on that day. Payments carry a time of day,
// so a plain date (midnight) would leave out the ones made later that day.
export const endOfDay = (iso: string): string => (iso ? `${iso}T23:59:59.999Z` : '');

// ---- the form ----
export interface PaymentFormValue {
  invoice: string;
  amount: number | null;
  method: PaymentMethod;
  paidAt: string; // YYYY-MM-DD
  reference: string;
  notes: string;
}

// Paying a known invoice starts with the full balance, paid today in cash.
export function formFromInvoice(invoice: { id: string; balance: number } | null, now: Date = new Date()): PaymentFormValue {
  return {
    invoice: invoice ? invoice.id : '',
    amount: invoice ? invoice.balance : null,
    method: 'cash',
    paidAt: todayIso(now),
    reference: '',
    notes: '',
  };
}

// A payment made today is sent without a date, so the server stamps the exact time it was recorded.
export function payloadFromForm(v: PaymentFormValue, now: Date = new Date()): PaymentInput {
  const payload: PaymentInput = { invoice: v.invoice, amount: roundMoney(v.amount ?? 0), method: v.method };
  if (v.paidAt && v.paidAt !== todayIso(now)) payload.paidAt = v.paidAt;
  if (v.reference.trim()) payload.reference = v.reference.trim();
  if (v.notes.trim()) payload.notes = v.notes.trim();
  return payload;
}

// ---- the unpaid-invoice picker ----
export interface UnpaidInvoiceOption {
  id: string;
  invoiceNumber: string;
  tenantId: string;
  tenantName: string;
  unitNumber: string;
  dueDate: string;
  balance: number;
}

export const optionFromInvoice = (
  i: Pick<Invoice, 'id' | 'invoiceNumber' | 'tenant' | 'unit' | 'dueDate' | 'balance'>,
): UnpaidInvoiceOption => ({
  id: i.id,
  invoiceNumber: i.invoiceNumber,
  tenantId: i.tenant.id,
  tenantName: i.tenant.name,
  unitNumber: i.unit.unitNumber,
  dueDate: i.dueDate,
  balance: i.balance,
});

// Grouped by tenant (A to Z), each tenant's invoices oldest due date first.
export function groupInvoiceOptions(options: readonly UnpaidInvoiceOption[]): { name: string; invoices: UnpaidInvoiceOption[] }[] {
  const groups = new Map<string, { name: string; invoices: UnpaidInvoiceOption[] }>();
  for (const o of options) {
    const group = groups.get(o.tenantId) ?? { name: o.tenantName, invoices: [] };
    group.invoices.push(o);
    groups.set(o.tenantId, group);
  }
  return [...groups.values()]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((g) => ({
      name: g.name,
      invoices: [...g.invoices].sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.invoiceNumber.localeCompare(b.invoiceNumber)),
    }));
}

export const invoiceOptionText = (o: UnpaidInvoiceOption, money: (n: number) => string): string =>
  `${o.invoiceNumber} · unit ${o.unitNumber} · due ${formatDate(o.dueDate)} · ${money(o.balance)} left`;

// ---- links such as /payments?invoice=... or /payments?tenant=...&status=reversed ----
export interface PaymentListQuery {
  invoice: string;
  tenant: string;
  lease: string;
  status: Payment['status'] | null; // null = the link did not say
}

export function parseListQuery(get: (key: string) => string | null): PaymentListQuery {
  const id = (v: string | null): string => (v && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v) ? v : '');
  const status = get('status');
  return {
    invoice: id(get('invoice')),
    tenant: id(get('tenant')),
    lease: id(get('lease')),
    status: status === 'completed' || status === 'reversed' ? status : null,
  };
}
