const { camel } = require('../../db');
const { round2 } = require('../../utils/money');
const { startOfTodayUtc } = require('../../utils/dates');

const PAYABLE = ['open', 'partially_paid'];

// An invoice together with its tenant, unit and the unit's property.
const INVOICE_SELECT = `
  SELECT i.*, t.name AS tenant_name, t.phone AS tenant_phone, u.unit_number, p.id AS property_id, p.name AS property_name
  FROM invoices i
  JOIN tenants t ON t.id = i.tenant_id
  JOIN units u ON u.id = i.unit_id
  JOIN properties p ON p.id = u.property_id`;

// The status follows from the money: nothing left to pay = paid, something paid = partially paid.
const statusFor = (total, paid) => (paid >= total ? 'paid' : paid > 0 ? 'partially_paid' : 'open');

// The invoice's total, paid amount and balance after a payment (or a reversal, with a negative amount).
function afterPayment(invoice, amount) {
  const paid = Math.max(0, round2(invoice.amount_paid + amount));
  return { amount_paid: paid, balance: round2(invoice.total - paid), status: statusFor(invoice.total, paid) };
}

// An invoice as the website sees it. With the joined columns the tenant and unit are small objects; otherwise just ids.
function shapeInvoice(row) {
  const {
    tenant_name: tenantName, tenant_phone: tenantPhone, unit_number: unitNumber,
    property_id: propertyId, property_name: propertyName, generation_key: _key, ...rest
  } = row;
  const out = camel(rest);
  out.lease = out.leaseId;
  if ('unit_number' in row) {
    out.unit = { id: row.unit_id, unitNumber, property: { id: propertyId, name: propertyName } };
    out.tenant = { id: row.tenant_id, name: tenantName, ...(tenantPhone ? { phone: tenantPhone } : {}) };
  } else {
    out.unit = out.unitId;
    out.tenant = out.tenantId;
  }
  delete out.leaseId;
  delete out.unitId;
  delete out.tenantId;
  out.isOverdue = PAYABLE.includes(row.status) && row.balance > 0 && row.due_date < startOfTodayUtc();
  return out;
}

module.exports = { PAYABLE, INVOICE_SELECT, statusFor, afterPayment, shapeInvoice };
