import {
  activeLeases,
  canComment,
  canReopen,
  canWithdraw,
  dueText,
  homeName,
  leaseEndText,
  needsUnitChoice,
  requestPayload,
  requestStatusLabel,
  summarize,
} from './portal-form';

const now = new Date('2026-06-15T10:00:00.000Z');
const inv = (id: string, status: 'open' | 'partially_paid' | 'paid' | 'void', balance: number, dueDate: string, isOverdue = false) => ({
  id,
  status,
  balance,
  dueDate,
  isOverdue,
});

describe('what the tenant owes', () => {
  it('adds up only unpaid invoices, and splits out what is overdue', () => {
    const s = summarize([
      inv('a', 'open', 1000, '2026-06-01T00:00:00.000Z', true),
      inv('b', 'partially_paid', 250.5, '2026-07-01T00:00:00.000Z'),
      inv('c', 'paid', 0, '2026-05-01T00:00:00.000Z'),
      inv('d', 'void', 900, '2026-05-01T00:00:00.000Z'),
    ]);
    expect(s.due).toBe(1250.5);
    expect(s.overdue).toBe(1000);
    expect(s.overdueCount).toBe(1);
    expect(s.unpaidCount).toBe(2);
    expect(s.next?.id).toBe('a');
  });

  it('is all zero when nothing is owed', () => {
    expect(summarize([])).toEqual({ due: 0, overdue: 0, overdueCount: 0, unpaidCount: 0, next: null });
    expect(summarize([inv('x', 'paid', 0, '2026-06-01T00:00:00.000Z')]).next).toBe(null);
  });

  it('picks the invoice due soonest, not the first in the list', () => {
    const s = summarize([inv('late', 'open', 5, '2026-09-01T00:00:00.000Z'), inv('soon', 'open', 5, '2026-07-01T00:00:00.000Z')]);
    expect(s.next?.id).toBe('soon');
  });

  it('adds cents without drift', () => {
    expect(summarize([inv('a', 'open', 0.1, '2026-06-20T00:00:00.000Z'), inv('b', 'open', 0.2, '2026-06-21T00:00:00.000Z')]).due).toBe(0.3);
  });

  it('says when something is due', () => {
    expect(dueText('2026-06-12T00:00:00.000Z', now)).toBe('3 days overdue');
    expect(dueText('2026-06-14T00:00:00.000Z', now)).toBe('1 day overdue');
    expect(dueText('2026-06-15T00:00:00.000Z', now)).toBe('due today');
    expect(dueText('2026-06-16T00:00:00.000Z', now)).toBe('due tomorrow');
    expect(dueText('2026-06-25T00:00:00.000Z', now)).toBe('due in 10 days');
  });
});

describe('leases', () => {
  it('keeps only active leases', () => {
    expect(activeLeases([{ status: 'active' }, { status: 'expired' }, { status: 'draft' }, { status: 'active' }]).length).toBe(2);
  });

  it('says how long a lease has left', () => {
    expect(leaseEndText({ status: 'active', endDate: '2026-06-30T00:00:00.000Z' }, now)).toBe('Ends in 15 days');
    expect(leaseEndText({ status: 'active', endDate: '2026-06-15T00:00:00.000Z' }, now)).toBe('Ends today');
    expect(leaseEndText({ status: 'expired', endDate: '2026-05-01T00:00:00.000Z' }, now)).toBe('Ended');
    expect(leaseEndText({ status: 'terminated', endDate: '2026-12-01T00:00:00.000Z' }, now)).toBe('Ended early');
    expect(leaseEndText({ status: 'draft', endDate: '2026-12-01T00:00:00.000Z' }, now)).toBe('Not started yet');
  });

  it('names a home', () => {
    expect(homeName({ unit: { id: 'u', unitNumber: '4B', property: { id: 'p', name: 'Palm Court' } } })).toBe('Palm Court · Unit 4B');
    expect(homeName({ unit: { id: 'u', unitNumber: '4B' } })).toBe('Unit 4B');
  });
});

describe('repair requests', () => {
  it('uses plain words for each stage', () => {
    expect(requestStatusLabel('open')).toBe('Received');
    expect(requestStatusLabel('resolved')).toBe('Fixed');
    expect(requestStatusLabel('in_progress')).toBe('In progress');
  });

  it('lets a tenant withdraw before assignment and reopen a fixed one, as the server does', () => {
    expect(canWithdraw('open')).toBe(true);
    expect(canWithdraw('assigned')).toBe(false);
    expect(canReopen('resolved')).toBe(true);
    expect(canReopen('closed')).toBe(false);
    expect(canComment('in_progress')).toBe(true);
    expect(canComment('closed')).toBe(false);
    expect(canComment('cancelled')).toBe(false);
  });

  it('asks which home only when there are several', () => {
    expect(needsUnitChoice(0)).toBe(false);
    expect(needsUnitChoice(1)).toBe(false);
    expect(needsUnitChoice(2)).toBe(true);
  });

  it('builds the request, trimmed, with the unit only when chosen', () => {
    const base = {
      unit: '',
      title: ' Heater is broken ',
      description: ' No heat since Monday ',
      category: 'hvac' as const,
      priority: 'high' as const,
      permissionToEnter: true,
      accessNotes: '',
    };
    expect(requestPayload(base)).toEqual({
      title: 'Heater is broken',
      description: 'No heat since Monday',
      category: 'hvac',
      priority: 'high',
      permissionToEnter: true,
    });
    expect(requestPayload({ ...base, unit: 'u1', accessNotes: ' key with the guard ' })).toEqual({
      unit: 'u1',
      title: 'Heater is broken',
      description: 'No heat since Monday',
      category: 'hvac',
      priority: 'high',
      permissionToEnter: true,
      accessNotes: 'key with the guard',
    });
  });
});
