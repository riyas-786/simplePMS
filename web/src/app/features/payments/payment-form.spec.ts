import {
  STATUS_FILTERS,
  formFromInvoice,
  groupInvoiceOptions,
  hasAtMostTwoDecimals,
  invoiceOptionText,
  endOfDay,
  isOverBalance,
  optionFromInvoice,
  parseListQuery,
  payloadFromForm,
  referenceLabel,
  statusLabel,
} from './payment-form';

const now = new Date('2026-06-15T10:00:00.000Z');

describe('payment amounts', () => {
  it('accepts cents but not fractions of a cent', () => {
    expect(hasAtMostTwoDecimals(12.5)).toBe(true);
    expect(hasAtMostTwoDecimals(12.34)).toBe(true);
    expect(hasAtMostTwoDecimals(100)).toBe(true);
    expect(hasAtMostTwoDecimals(10.123)).toBe(false);
    expect(hasAtMostTwoDecimals(0.1 + 0.2)).toBe(true);
  });

  it('knows when a payment is more than the invoice still owes', () => {
    expect(isOverBalance(700, 625)).toBe(true);
    expect(isOverBalance(625, 625)).toBe(false);
    expect(isOverBalance(624.99, 625)).toBe(false);
    expect(isOverBalance(100.1, 100.1)).toBe(false);
  });

  it('words the reference box by how the money was paid', () => {
    expect(referenceLabel('cheque')).toBe('Cheque number (optional)');
    expect(referenceLabel('bank_transfer')).toBe('Transfer reference (optional)');
    expect(referenceLabel('card')).toBe('Card approval code (optional)');
    expect(referenceLabel('online')).toBe('Transaction ID (optional)');
    expect(referenceLabel('cash')).toBe('Reference (optional)');
    expect(referenceLabel('other')).toBe('Reference (optional)');
  });
});

describe('payment form', () => {
  it('starts with the full balance, paid today in cash', () => {
    expect(formFromInvoice({ id: 'i1', balance: 625 }, now)).toEqual({
      invoice: 'i1',
      amount: 625,
      method: 'cash',
      paidAt: '2026-06-15',
      reference: '',
      notes: '',
    });
  });

  it('starts empty when no invoice is chosen yet', () => {
    const v = formFromInvoice(null, now);
    expect(v.invoice).toBe('');
    expect(v.amount).toBeNull();
  });

  it('sends a payment made today without a date, so the server stamps the exact time', () => {
    const payload = payloadFromForm({ ...formFromInvoice({ id: 'i1', balance: 100 }, now), amount: 100.456 }, now);
    expect(payload).toEqual({ invoice: 'i1', amount: 100.46, method: 'cash' });
  });

  it('sends the date of an earlier payment, with the reference and notes when given', () => {
    const payload = payloadFromForm(
      { invoice: 'i1', amount: 400, method: 'cheque', paidAt: '2026-06-10', reference: ' 004512 ', notes: ' Post-dated ' },
      now,
    );
    expect(payload).toEqual({ invoice: 'i1', amount: 400, method: 'cheque', paidAt: '2026-06-10', reference: '004512', notes: 'Post-dated' });
  });
});

describe('unpaid invoice picker', () => {
  const inv = (id: string, number: string, tenantId: string, tenantName: string, due: string, balance: number) =>
    optionFromInvoice({ id, invoiceNumber: number, tenant: { id: tenantId, name: tenantName }, unit: { id: 'u', unitNumber: '12B' }, dueDate: due, balance });

  it('groups by tenant (A to Z) with the oldest due date first', () => {
    const groups = groupInvoiceOptions([
      inv('1', 'INV-3', 't2', 'Zed Tenant', '2026-07-01T00:00:00.000Z', 50),
      inv('2', 'INV-2', 't1', 'Amira Khan', '2026-07-01T00:00:00.000Z', 80),
      inv('3', 'INV-1', 't1', 'Amira Khan', '2026-06-01T00:00:00.000Z', 90),
    ]);
    expect(groups.map((g) => g.name)).toEqual(['Amira Khan', 'Zed Tenant']);
    expect(groups[0].invoices.map((i) => i.invoiceNumber)).toEqual(['INV-1', 'INV-2']);
  });

  it('keeps two tenants with the same name apart', () => {
    const groups = groupInvoiceOptions([inv('1', 'A', 't1', 'Sam Lee', '2026-06-01T00:00:00.000Z', 1), inv('2', 'B', 't2', 'Sam Lee', '2026-06-01T00:00:00.000Z', 1)]);
    expect(groups.length).toBe(2);
  });

  it('describes each invoice with its unit, due date and what is left', () => {
    const text = invoiceOptionText(inv('1', 'INV-2026-00007', 't1', 'Amira', '2026-06-01T00:00:00.000Z', 625), (n) => `$${n}`);
    expect(text).toContain('INV-2026-00007');
    expect(text).toContain('unit 12B');
    expect(text).toContain('2026');
    expect(text).toContain('$625 left');
  });
});

describe('labels and links', () => {
  it('has friendly names', () => {
    expect(statusLabel('completed')).toBe('Received');
    expect(statusLabel('reversed')).toBe('Reversed');
    expect(STATUS_FILTERS.length).toBe(2);
  });

  it('reads filters from a link and ignores anything invalid', () => {
    const query = (o: Record<string, string>) => parseListQuery((k) => o[k] ?? null);
    const id = '4d4d4d4d-4d4d-4d4d-8d4d-4d4d4d4d4d4d'; // ids are UUIDs
    expect(query({ invoice: id, status: 'reversed' })).toEqual({ invoice: id, tenant: '', lease: '', status: 'reversed' });
    expect(query({ tenant: 'nope', status: 'bogus' })).toEqual({ invoice: '', tenant: '', lease: '', status: null });
    expect(query({})).toEqual({ invoice: '', tenant: '', lease: '', status: null });
  });
});

describe('date filter', () => {
  it('makes a "to" date include the whole day', () => {
    expect(endOfDay('2026-06-30')).toBe('2026-06-30T23:59:59.999Z');
    expect(endOfDay('')).toBe('');
  });
});
