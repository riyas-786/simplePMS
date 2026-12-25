import {
  STATUS_FILTERS,
  blankLine,
  defaultDueDate,
  dueHint,
  formFromInvoice,
  generateMessage,
  invoiceTitle,
  isBelowPaid,
  isLate,
  leaseOptionText,
  lineAmountForForm,
  lineAmountForPayload,
  lineTotal,
  lineTypeLabel,
  parseListQuery,
  payloadFromForm,
  statusLabel,
  statusParams,
  typeLabel,
} from './invoice-form';
import type { Invoice } from '../../core/models';

const invoice: Invoice = {
  id: 'i1',
  invoiceNumber: 'INV-2026-00001',
  lease: 'lease1',
  unit: { id: 'u1', unitNumber: '12B', property: { name: 'Palm Court' } },
  tenant: { id: 't1', name: 'Amira Khan' },
  type: 'adhoc',
  issueDate: '2026-06-01T00:00:00.000Z',
  dueDate: '2026-06-15T00:00:00.000Z',
  lineItems: [
    { description: 'Water bill', type: 'utility', amount: 80 },
    { description: 'Goodwill', type: 'discount', amount: -20 },
  ],
  total: 60,
  amountPaid: 0,
  balance: 60,
  status: 'open',
  isOverdue: false,
  notes: 'June',
  createdAt: '2026-06-01T00:00:00.000Z',
  updatedAt: '2026-06-01T00:00:00.000Z',
};

describe('charge lines', () => {
  it('stores a discount as a negative amount but shows it as a normal number', () => {
    expect(lineAmountForPayload('discount', 20)).toBe(-20);
    expect(lineAmountForPayload('discount', -20)).toBe(-20);
    expect(lineAmountForPayload('utility', 80.456)).toBe(80.46);
    expect(lineAmountForForm({ amount: -20 })).toBe(20);
  });

  it('adds the lines up, with discounts taking away, ignoring lines with no amount yet', () => {
    expect(lineTotal([{ type: 'utility', amount: 80 }, { type: 'discount', amount: 20 }, { type: 'other', amount: null }])).toBe(60);
    expect(lineTotal([])).toBe(0);
    expect(lineTotal([{ type: 'other', amount: 0.1 }, { type: 'other', amount: 0.2 }])).toBe(0.3);
  });

  it('knows when the new total is below what was already paid', () => {
    expect(isBelowPaid(50, 60)).toBe(true);
    expect(isBelowPaid(60, 60)).toBe(false);
    expect(isBelowPaid(100.1, 100.1)).toBe(false);
  });
});

describe('invoice form', () => {
  it('starts with one blank line and a due date two weeks away', () => {
    const v = formFromInvoice(null, { lease: 'l9' }, new Date('2026-06-15T10:00:00.000Z'));
    expect(v.lease).toBe('l9');
    expect(v.dueDate).toBe('2026-06-29');
    expect(v.lines).toEqual([blankLine()]);
    expect(defaultDueDate(new Date('2026-12-25T00:00:00.000Z'))).toBe('2027-01-08');
  });

  it('fills an existing invoice, with the discount shown as a positive amount', () => {
    const v = formFromInvoice(invoice);
    expect(v.dueDate).toBe('2026-06-15');
    expect(v.lines).toEqual([
      { description: 'Water bill', type: 'utility', amount: 80 },
      { description: 'Goodwill', type: 'discount', amount: 20 },
    ]);
  });

  it('create: sends the lease, the lines and the optional period and notes', () => {
    const payload = payloadFromForm(
      {
        lease: 'l1',
        dueDate: '2026-07-01',
        periodStart: '2026-06-01',
        periodEnd: '2026-06-30',
        notes: ' June ',
        lines: [{ description: ' Water ', type: 'utility', amount: 45.5 }, { description: 'Goodwill', type: 'discount', amount: 5 }],
      },
      'create',
    );
    expect(payload).toEqual({
      lease: 'l1',
      dueDate: '2026-07-01',
      periodStart: '2026-06-01',
      periodEnd: '2026-06-30',
      notes: 'June',
      lineItems: [
        { description: 'Water', type: 'utility', amount: 45.5 },
        { description: 'Goodwill', type: 'discount', amount: -5 },
      ],
    });
  });

  it('create: leaves out an empty period and notes', () => {
    const payload = payloadFromForm({ lease: 'l1', dueDate: '2026-07-01', periodStart: '', periodEnd: '', notes: '', lines: [{ description: 'Fee', type: 'other', amount: 10 }] }, 'create');
    expect('periodStart' in payload).toBe(false);
    expect('notes' in payload).toBe(false);
  });

  it('edit: sends only the due date, notes and lines, never the lease or period', () => {
    const payload = payloadFromForm(formFromInvoice(invoice), 'edit');
    expect(Object.keys(payload).sort()).toEqual(['dueDate', 'lineItems', 'notes']);
    expect(payload.lineItems).toEqual(invoice.lineItems);
    expect(payloadFromForm({ ...formFromInvoice(invoice), notes: '' }, 'edit').notes).toBe('');
  });
});

describe('list wording', () => {
  const now = new Date('2026-06-15T09:00:00.000Z');
  const inv = (status: Invoice['status'], dueDate: string) => ({ status, dueDate });

  it('says how late or how soon an unpaid invoice is', () => {
    expect(dueHint(inv('open', '2026-06-05T00:00:00.000Z'), now)).toBe('10 days overdue');
    expect(dueHint(inv('open', '2026-06-14T00:00:00.000Z'), now)).toBe('1 day overdue');
    expect(dueHint(inv('partially_paid', '2026-06-15T00:00:00.000Z'), now)).toBe('due today');
    expect(dueHint(inv('open', '2026-06-18T00:00:00.000Z'), now)).toBe('due in 3 days');
    expect(dueHint(inv('open', '2026-08-18T00:00:00.000Z'), now)).toBe('');
  });

  it('says nothing for paid or cancelled invoices', () => {
    expect(dueHint(inv('paid', '2026-06-01T00:00:00.000Z'), now)).toBe('');
    expect(dueHint(inv('void', '2026-06-01T00:00:00.000Z'), now)).toBe('');
    expect(isLate(inv('open', '2026-06-01T00:00:00.000Z'), now)).toBe(true);
    expect(isLate(inv('paid', '2026-06-01T00:00:00.000Z'), now)).toBe(false);
    expect(isLate(inv('open', '2026-06-15T00:00:00.000Z'), now)).toBe(false);
  });

  it('titles each kind of invoice', () => {
    const rent = { type: 'rent' as const, periodStart: '2026-11-01T00:00:00.000Z', periodEnd: '2026-11-30T00:00:00.000Z', lineItems: [] };
    expect(invoiceTitle(rent)).toContain('Rent');
    expect(invoiceTitle(rent)).toContain('2026');
    expect(invoiceTitle({ type: 'deposit', lineItems: [] })).toBe('Security deposit');
    expect(invoiceTitle(invoice)).toBe('Water bill and 1 more');
    expect(invoiceTitle({ type: 'adhoc', lineItems: [{ description: 'Key replacement', type: 'other', amount: 25 }] })).toBe('Key replacement');
  });

  it('words the result of creating invoices now', () => {
    expect(generateMessage({ leases: 4, created: 0 })).toBe('No new invoices were due. Everything is up to date.');
    expect(generateMessage({ leases: 4, created: 3 })).toBe('Created 3 invoices for 4 active leases.');
    expect(generateMessage({ leases: 1, created: 1 })).toBe('Created 1 invoice for 1 active lease.');
  });

  it('has friendly names', () => {
    expect(statusLabel('open')).toBe('Unpaid');
    expect(statusLabel('void')).toBe('Cancelled');
    expect(typeLabel('adhoc')).toBe('Other charge');
    expect(lineTypeLabel('late_fee')).toBe('Late fee');
    expect(STATUS_FILTERS[0].value).toBe('overdue');
  });

  it('names a lease in the picker, marking ended ones', () => {
    const lease = { tenant: { name: 'Amira Khan' }, unit: { unitNumber: '12B', property: { name: 'Palm Court' } }, status: 'active' as const };
    expect(leaseOptionText(lease)).toBe('Amira Khan · 12B, Palm Court');
    expect(leaseOptionText({ ...lease, status: 'terminated' })).toBe('Amira Khan · 12B, Palm Court (terminated)');
  });
});

describe('links', () => {
  const query = (o: Record<string, string>) => parseListQuery((k) => o[k] ?? null);
  const id = '2b2b2b2b-2b2b-4b2b-8b2b-2b2b2b2b2b2b'; // ids are UUIDs

  it('reads filters from a link and ignores anything invalid', () => {
    expect(query({ overdue: 'true' })).toEqual({ tenant: '', lease: '', status: 'overdue' });
    expect(query({ tenant: id, lease: id, status: 'paid' })).toEqual({ tenant: id, lease: id, status: 'paid' });
    expect(query({ tenant: 'nope', status: 'bogus' })).toEqual({ tenant: '', lease: '', status: '' });
    expect(query({ status: 'overdue' }).status).toBe('');
    expect(query({})).toEqual({ tenant: '', lease: '', status: '' });
  });

  it('turns the list choice into API parameters', () => {
    expect(statusParams('overdue')).toEqual({ overdue: 'true' });
    expect(statusParams('paid')).toEqual({ status: 'paid' });
    expect(statusParams('')).toEqual({});
  });
});
