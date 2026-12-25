// Pure workflow rules (no database), unit-tested in test/maintenance.test.js.

const ACTIVE_STATUSES = ['open', 'assigned', 'in_progress', 'on_hold'];

// Every state change the system allows at all.
const TRANSITIONS = {
  open: ['assigned', 'in_progress', 'cancelled'],
  assigned: ['open', 'in_progress', 'on_hold', 'cancelled'],
  in_progress: ['on_hold', 'resolved', 'cancelled'],
  on_hold: ['in_progress', 'cancelled'],
  resolved: ['closed', 'open'], // "open" = reopened
  closed: ['open'],
  cancelled: ['open'],
};

// Roles other than admin/manager only get a subset.
const RESTRICTED = {
  maintenance: {
    assigned: ['in_progress', 'on_hold'],
    in_progress: ['on_hold', 'resolved'],
    on_hold: ['in_progress'],
  },
  tenant: {
    open: ['cancelled'], // a tenant can withdraw a request only before it is assigned
    resolved: ['open'], // ...or reopen one that was marked resolved
  },
};

// Returns 'ok', 'invalid' (not a valid move from this state) or 'forbidden' (valid, but not for this role).
function checkTransition(role, from, to) {
  if (!(TRANSITIONS[from] || []).includes(to)) return 'invalid';
  if (role === 'admin' || role === 'manager') return 'ok';
  const allowed = (RESTRICTED[role] && RESTRICTED[role][from]) || [];
  return allowed.includes(to) ? 'ok' : 'forbidden';
}

const STAFF_EDITABLE = [
  'title', 'description', 'category', 'priority', 'scheduledFor', 'estimatedCost',
  'actualCost', 'resolutionNotes', 'permissionToEnter', 'accessNotes', 'photos',
];
const EDITABLE_BY_ROLE = {
  admin: STAFF_EDITABLE,
  manager: STAFF_EDITABLE,
  maintenance: ['actualCost', 'resolutionNotes', 'scheduledFor'],
};

function disallowedFields(role, keys) {
  const allowed = EDITABLE_BY_ROLE[role] || [];
  return keys.filter((k) => !allowed.includes(k));
}

// What a tenant may see of a request: no costs, no internal notes, no staff-only details.
function toTenantView(obj) {
  const view = { ...obj };
  for (const key of ['estimatedCost', 'actualCost', 'chargedInvoice', 'chargedAmount', 'resolutionNotes', 'reportedBy']) {
    delete view[key];
  }
  view.comments = (obj.comments || [])
    .filter((c) => !c.internal)
    .map(({ internal, ...rest }) => rest);
  view.statusHistory = (obj.statusHistory || []).map((h) => ({ status: h.status, changedAt: h.changedAt }));
  return view;
}

module.exports = {
  ACTIVE_STATUSES,
  TRANSITIONS,
  checkTransition,
  disallowedFields,
  toTenantView,
};
