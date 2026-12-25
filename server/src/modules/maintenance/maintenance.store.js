const { camel } = require('../../db');
const { toTenantView } = require('./maintenance.rules');

// A repair request together with the names the screens show next to it.
const REQUEST_SELECT = `
  SELECT m.*, p.name AS property_name, u.unit_number, t.name AS tenant_name, t.phone AS tenant_phone,
         a.name AS assignee_name, a.phone AS assignee_phone,
         ci.invoice_number AS ci_number, ci.status AS ci_status, ci.balance AS ci_balance
  FROM maintenance_requests m
  JOIN properties p ON p.id = m.property_id
  LEFT JOIN units u ON u.id = m.unit_id
  LEFT JOIN tenants t ON t.id = m.tenant_id
  LEFT JOIN users a ON a.id = m.assigned_to
  LEFT JOIN invoices ci ON ci.id = m.charged_invoice_id`;

const JOINED = [
  'property_name', 'unit_number', 'tenant_name', 'tenant_phone', 'assignee_name', 'assignee_phone',
  'ci_number', 'ci_status', 'ci_balance',
];

// What a tenant never gets in a list.
const TENANT_HIDDEN = ['comments', 'statusHistory', 'estimatedCost', 'actualCost', 'chargedInvoice', 'chargedAmount', 'resolutionNotes', 'reportedBy'];

// mode: 'detail' (one request, with comments and history), 'list' (leaves them out), 'tenantList' (the tenant portal list).
// authors: Map of user id -> name, for the comments.
function shapeRequest(row, { role, mode = 'detail', authors = new Map() } = {}) {
  const base = Object.fromEntries(Object.entries(row).filter(([k]) => !JOINED.includes(k)));
  const out = camel(base);
  const isTenant = role === 'tenant';
  const contact = (phone) => (!isTenant && phone ? { phone } : {});

  out.property = { id: row.property_id, name: row.property_name };
  if (row.unit_id) out.unit = { id: row.unit_id, unitNumber: row.unit_number };
  if (row.tenant_id) out.tenant = { id: row.tenant_id, name: row.tenant_name, ...contact(row.tenant_phone) };
  if (row.assigned_to) out.assignedTo = { id: row.assigned_to, name: row.assignee_name, ...contact(row.assignee_phone) };
  delete out.propertyId;
  delete out.unitId;
  delete out.tenantId;
  delete out.version;

  if (row.charged_invoice_id) {
    out.chargedInvoice =
      mode === 'detail' && !isTenant
        ? { id: row.charged_invoice_id, invoiceNumber: row.ci_number, status: row.ci_status, balance: row.ci_balance }
        : row.charged_invoice_id;
  }
  delete out.chargedInvoiceId;

  if (mode === 'detail') {
    out.comments = (row.comments || []).map((c) => ({ ...c, author: authors.has(c.author) ? { id: c.author, name: authors.get(c.author) } : null }));
  } else {
    delete out.comments;
    delete out.statusHistory;
  }
  if (mode === 'tenantList') for (const k of TENANT_HIDDEN) delete out[k];
  return mode === 'detail' && isTenant ? toTenantView(out) : out;
}

module.exports = { REQUEST_SELECT, shapeRequest };
