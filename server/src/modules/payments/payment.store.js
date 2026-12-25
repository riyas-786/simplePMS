const { camel } = require('../../db');

// A payment together with its invoice, its tenant and who recorded it.
const PAYMENT_SELECT = `
  SELECT pm.*, i.invoice_number, i.total AS invoice_total, i.amount_paid AS invoice_paid, i.balance AS invoice_balance,
         i.status AS invoice_status, t.name AS tenant_name, r.name AS recorder_name
  FROM payments pm
  JOIN invoices i ON i.id = pm.invoice_id
  LEFT JOIN tenants t ON t.id = pm.tenant_id
  LEFT JOIN users r ON r.id = pm.recorded_by`;

// A payment as the website sees it. With the joined columns the invoice and tenant are small objects; otherwise just ids.
// withRecorder: also show who recorded it by name (only on a single payment).
function shapePayment(row, { withRecorder = false } = {}) {
  const {
    invoice_number: invoiceNumber, invoice_total: total, invoice_paid: amountPaid, invoice_balance: balance,
    invoice_status: status, tenant_name: tenantName, recorder_name: recorderName, ...rest
  } = row;
  const out = camel(rest);
  out.invoice = out.invoiceId;
  out.lease = out.leaseId;
  out.tenant = out.tenantId;
  if ('invoice_number' in row) {
    out.invoice = { id: row.invoice_id, invoiceNumber, total, amountPaid, balance, status };
    if (row.tenant_id && tenantName) out.tenant = { id: row.tenant_id, name: tenantName };
  }
  if (withRecorder && row.recorded_by && recorderName) out.recordedBy = { id: row.recorded_by, name: recorderName };
  delete out.invoiceId;
  delete out.leaseId;
  delete out.tenantId;
  if (!out.lease) delete out.lease;
  if (!out.tenant) delete out.tenant;
  return out;
}

module.exports = { PAYMENT_SELECT, shapePayment };
