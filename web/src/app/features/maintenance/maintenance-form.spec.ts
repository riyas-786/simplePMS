import {
  VIEWS,
  canAssign,
  canCharge,
  canChangeStatus,
  canCreate,
  canEdit,
  categoryLabel,
  createPayload,
  editFormFrom,
  moveLabel,
  nextStatuses,
  parseListQuery,
  priorityLabel,
  statusLabel,
  statusPayload,
  updatePayload,
  viewParams,
} from './maintenance-form';
import type { MaintenanceRequest } from '../../core/models';

const request = (over: Partial<MaintenanceRequest> = {}): MaintenanceRequest => ({
  id: 'r1',
  requestNumber: 'MNT-000001',
  property: { id: 'p1', name: 'Palm Court' },
  unit: { id: 'u1', unitNumber: '4B' },
  tenant: { id: 't1', name: 'Sara' },
  title: 'Leaking tap',
  description: 'Kitchen tap drips',
  category: 'plumbing',
  priority: 'medium',
  status: 'open',
  source: 'staff',
  permissionToEnter: false,
  createdAt: '2026-06-01T08:00:00.000Z',
  updatedAt: '2026-06-01T08:00:00.000Z',
  ...over,
});

describe('maintenance words', () => {
  it('names categories, priorities and statuses', () => {
    expect(categoryLabel('hvac')).toBe('Heating and cooling');
    expect(priorityLabel('urgent')).toBe('Urgent');
    expect(statusLabel('in_progress')).toBe('In progress');
  });

  it('names the moves by where they start', () => {
    expect(moveLabel('assigned', 'in_progress')).toBe('Start work');
    expect(moveLabel('on_hold', 'in_progress')).toBe('Resume work');
    expect(moveLabel('resolved', 'open')).toBe('Reopen');
    expect(moveLabel('assigned', 'open')).toBe('Take off the assignee');
  });
});

describe('the list views', () => {
  it('turns "open work" and "waiting to be assigned" into the API filters', () => {
    expect(viewParams('active')).toEqual({ open: 'true' });
    expect(viewParams('unassigned')).toEqual({ unassigned: 'true' });
    expect(viewParams('resolved')).toEqual({ status: 'resolved' });
    expect(viewParams('')).toEqual({});
  });

  it('opens on open work by default', () => {
    expect(VIEWS[0].value).toBe('active');
  });

  it('reads the links the dashboard makes', () => {
    const q = (o: Record<string, string>) => parseListQuery((k) => o[k] ?? null);
    expect(q({ priority: 'urgent', open: 'true' })).toEqual({ view: 'active', priority: 'urgent', property: '' });
    expect(q({ unassigned: 'true' }).view).toBe('unassigned');
    expect(q({ view: 'resolved' }).view).toBe('resolved');
    expect(q({ view: 'nonsense' }).view).toBe(null);
    expect(q({ priority: 'nonsense' }).priority).toBe('');
    expect(q({ property: 'not-an-id' }).property).toBe('');
    const id = '3c3c3c3c-3c3c-4c3c-8c3c-3c3c3c3c3c3c'; // ids are UUIDs
    expect(q({ property: id }).property).toBe(id);
    expect(q({ property: 'a'.repeat(24) }).property).toBe(''); // the old 24-letter ids are no longer valid
    expect(q({})).toEqual({ view: null, priority: '', property: '' });
  });
});

describe('who can move a request where', () => {
  it('lets managers and admins make every valid move except "assigned"', () => {
    for (const role of ['admin', 'manager'] as const) {
      expect(nextStatuses(role, 'open')).toEqual(['in_progress', 'cancelled']);
      expect(nextStatuses(role, 'assigned')).toEqual(['open', 'in_progress', 'on_hold', 'cancelled']);
      expect(nextStatuses(role, 'resolved')).toEqual(['closed', 'open']);
      expect(nextStatuses(role, 'closed')).toEqual(['open']);
    }
  });

  it('keeps maintenance staff to moving assigned work forward', () => {
    expect(nextStatuses('maintenance', 'assigned')).toEqual(['in_progress', 'on_hold']);
    expect(nextStatuses('maintenance', 'in_progress')).toEqual(['on_hold', 'resolved']);
    expect(nextStatuses('maintenance', 'on_hold')).toEqual(['in_progress']);
    expect(nextStatuses('maintenance', 'open')).toEqual([]);
    expect(nextStatuses('maintenance', 'resolved')).toEqual([]);
  });

  it('gives accountants, tenants and nobody nothing', () => {
    expect(nextStatuses('accountant', 'open')).toEqual([]);
    expect(nextStatuses('tenant', 'open')).toEqual([]);
    expect(nextStatuses(null, 'open')).toEqual([]);
  });

  it('shows each button only to the roles that may use it', () => {
    expect(canCreate('manager')).toBe(true);
    expect(canCreate('maintenance')).toBe(false);
    expect(canCreate('accountant')).toBe(false);
    expect(canAssign('manager', 'open')).toBe(true);
    expect(canAssign('manager', 'resolved')).toBe(false);
    expect(canAssign('maintenance', 'open')).toBe(false);
    expect(canChangeStatus('maintenance', 'assigned')).toBe(true);
    expect(canChangeStatus('accountant', 'assigned')).toBe(false);
    expect(canEdit('maintenance', 'in_progress')).toBe(true);
    expect(canEdit('manager', 'closed')).toBe(false);
    expect(canEdit('manager', 'cancelled')).toBe(false);
    expect(canEdit('accountant', 'open')).toBe(false);
  });

  it('allows billing the tenant only for finished work on a unit with a tenant, once', () => {
    expect(canCharge('manager', request({ status: 'resolved' }))).toBe(true);
    expect(canCharge('admin', request({ status: 'closed' }))).toBe(true);
    expect(canCharge('manager', request({ status: 'in_progress' }))).toBe(false);
    expect(canCharge('manager', request({ status: 'resolved', unit: null }))).toBe(false);
    expect(canCharge('manager', request({ status: 'resolved', tenant: null }))).toBe(false);
    expect(
      canCharge('manager', request({ status: 'resolved', chargedInvoice: { id: 'i', invoiceNumber: 'INV-1', status: 'open', balance: 5 } })),
    ).toBe(false);
    expect(canCharge('accountant', request({ status: 'resolved' }))).toBe(false);
  });
});

describe('a new request', () => {
  const base = {
    property: 'p1',
    unit: 'u1',
    title: '  Leaking tap ',
    description: ' drips ',
    category: 'plumbing' as const,
    priority: 'high' as const,
    permissionToEnter: true,
    accessNotes: '',
  };

  it('sends the unit when there is one, and trims the text', () => {
    expect(createPayload(base)).toEqual({
      unit: 'u1',
      title: 'Leaking tap',
      description: 'drips',
      category: 'plumbing',
      priority: 'high',
      permissionToEnter: true,
    });
  });

  it('sends the property for a common area, with access notes if given', () => {
    expect(createPayload({ ...base, unit: '', accessNotes: ' ask the guard ' })).toEqual({
      property: 'p1',
      title: 'Leaking tap',
      description: 'drips',
      category: 'plumbing',
      priority: 'high',
      permissionToEnter: true,
      accessNotes: 'ask the guard',
    });
  });
});

describe('editing a request', () => {
  const r = request({ estimatedCost: 50, scheduledFor: '2026-06-10T00:00:00.000Z', accessNotes: 'back door' });

  it('starts from what the request already says', () => {
    const f = editFormFrom(r);
    expect(f.scheduledFor).toBe('2026-06-10');
    expect(f.estimatedCost).toBe(50);
    expect(f.actualCost).toBe(null);
    expect(f.accessNotes).toBe('back door');
    expect(editFormFrom(request()).scheduledFor).toBe('');
  });

  it('sends nothing when nothing changed', () => {
    expect(updatePayload('manager', r, editFormFrom(r))).toEqual({});
    expect(updatePayload('maintenance', r, editFormFrom(r))).toEqual({});
  });

  it('sends only what changed for a manager', () => {
    const f = { ...editFormFrom(r), priority: 'urgent' as const, title: ' Burst pipe ', actualCost: 80.126 };
    expect(updatePayload('manager', r, f)).toEqual({ priority: 'urgent', title: 'Burst pipe', actualCost: 80.13 });
  });

  it('never lets maintenance staff send fields they may not edit', () => {
    const f = { ...editFormFrom(r), priority: 'urgent' as const, title: 'Other', estimatedCost: 999, actualCost: 70, resolutionNotes: 'Washer replaced', scheduledFor: '2026-06-12' };
    expect(updatePayload('maintenance', r, f)).toEqual({ actualCost: 70, resolutionNotes: 'Washer replaced', scheduledFor: '2026-06-12' });
  });
});

describe('changing the status', () => {
  it('sends the cost and notes only when resolving', () => {
    expect(statusPayload({ status: 'resolved', note: ' done ', actualCost: 42.5, resolutionNotes: ' new washer ' })).toEqual({
      status: 'resolved',
      note: 'done',
      actualCost: 42.5,
      resolutionNotes: 'new washer',
    });
    expect(statusPayload({ status: 'on_hold', note: '', actualCost: 42.5, resolutionNotes: 'x' })).toEqual({ status: 'on_hold' });
  });

  it('leaves a blank cost alone', () => {
    expect(statusPayload({ status: 'resolved', note: '', actualCost: null, resolutionNotes: '' })).toEqual({ status: 'resolved' });
  });
});
