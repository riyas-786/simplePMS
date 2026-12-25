const test = require('node:test');
const assert = require('node:assert/strict');
const {
  checkTransition,
  disallowedFields,
  toTenantView,
  TRANSITIONS,
} = require('../src/modules/maintenance/maintenance.rules');

test('managers and admins can make every valid move, and nothing invalid', () => {
  for (const role of ['admin', 'manager']) {
    assert.equal(checkTransition(role, 'open', 'assigned'), 'ok');
    assert.equal(checkTransition(role, 'in_progress', 'resolved'), 'ok');
    assert.equal(checkTransition(role, 'resolved', 'closed'), 'ok');
    assert.equal(checkTransition(role, 'closed', 'open'), 'ok');
    assert.equal(checkTransition(role, 'open', 'resolved'), 'invalid');
    assert.equal(checkTransition(role, 'closed', 'in_progress'), 'invalid');
    assert.equal(checkTransition(role, 'open', 'open'), 'invalid');
  }
});

test('every transition target is a known status', () => {
  const known = new Set(Object.keys(TRANSITIONS));
  for (const targets of Object.values(TRANSITIONS)) {
    for (const t of targets) assert.ok(known.has(t), `unknown status ${t}`);
  }
});

test('maintenance staff can only work assigned requests forward', () => {
  assert.equal(checkTransition('maintenance', 'assigned', 'in_progress'), 'ok');
  assert.equal(checkTransition('maintenance', 'in_progress', 'on_hold'), 'ok');
  assert.equal(checkTransition('maintenance', 'on_hold', 'in_progress'), 'ok');
  assert.equal(checkTransition('maintenance', 'in_progress', 'resolved'), 'ok');
  assert.equal(checkTransition('maintenance', 'open', 'in_progress'), 'forbidden');
  assert.equal(checkTransition('maintenance', 'resolved', 'closed'), 'forbidden');
  assert.equal(checkTransition('maintenance', 'in_progress', 'cancelled'), 'forbidden');
  assert.equal(checkTransition('maintenance', 'open', 'resolved'), 'invalid');
});

test('tenants can cancel only before assignment, and reopen resolved requests', () => {
  assert.equal(checkTransition('tenant', 'open', 'cancelled'), 'ok');
  assert.equal(checkTransition('tenant', 'resolved', 'open'), 'ok');
  assert.equal(checkTransition('tenant', 'assigned', 'cancelled'), 'forbidden');
  assert.equal(checkTransition('tenant', 'in_progress', 'cancelled'), 'forbidden');
  assert.equal(checkTransition('tenant', 'resolved', 'closed'), 'forbidden');
  assert.equal(checkTransition('tenant', 'open', 'assigned'), 'forbidden');
});

test('unknown roles get nothing', () => {
  assert.equal(checkTransition('accountant', 'open', 'assigned'), 'forbidden');
});

test('field edit permissions by role', () => {
  assert.deepEqual(disallowedFields('maintenance', ['actualCost', 'scheduledFor']), []);
  assert.deepEqual(disallowedFields('maintenance', ['title', 'actualCost', 'priority']), ['title', 'priority']);
  assert.deepEqual(disallowedFields('manager', ['title', 'priority', 'estimatedCost']), []);
  assert.deepEqual(disallowedFields('tenant', ['title']), ['title']);
});

test('tenant view hides costs, internal notes and staff details', () => {
  const raw = {
    id: '1',
    title: 'Leaking tap',
    status: 'in_progress',
    estimatedCost: 100,
    actualCost: 80,
    chargedInvoice: 'x',
    chargedAmount: 80,
    resolutionNotes: 'tenant left it running',
    reportedBy: 'u1',
    comments: [
      { message: 'Plumber coming Tuesday', internal: false, authorRole: 'manager' },
      { message: 'Probably tenant damage', internal: true, authorRole: 'manager' },
    ],
    statusHistory: [
      { status: 'open', changedBy: 'u1', changedAt: 'd1', note: 'private' },
      { status: 'assigned', changedBy: 'u2', changedAt: 'd2', note: 'Assigned to Sam' },
    ],
  };
  const view = toTenantView(raw);

  for (const key of ['estimatedCost', 'actualCost', 'chargedInvoice', 'chargedAmount', 'resolutionNotes', 'reportedBy']) {
    assert.equal(view[key], undefined, `${key} should be hidden`);
  }
  assert.equal(view.title, 'Leaking tap');
  assert.equal(view.comments.length, 1);
  assert.equal(view.comments[0].message, 'Plumber coming Tuesday');
  assert.equal('internal' in view.comments[0], false);
  assert.deepEqual(view.statusHistory, [
    { status: 'open', changedAt: 'd1' },
    { status: 'assigned', changedAt: 'd2' },
  ]);
  // original object is untouched
  assert.equal(raw.comments.length, 2);
  assert.equal(raw.actualCost, 80);
});
