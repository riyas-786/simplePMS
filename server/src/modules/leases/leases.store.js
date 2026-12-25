const { camel, compact } = require('../../db');

// A lease together with its unit (and the unit's property) and its tenant, ready to be shaped for the website.
const LEASE_SELECT = `
  SELECT l.*, u.unit_number, u.status AS unit_status, p.id AS property_id, p.name AS property_name,
         t.name AS tenant_name, t.email AS tenant_email, t.phone AS tenant_phone
  FROM leases l
  JOIN units u ON u.id = l.unit_id
  JOIN properties p ON p.id = u.property_id
  JOIN tenants t ON t.id = l.tenant_id`;

// A lease as the website sees it. With the joined columns the unit and tenant are small objects; otherwise just ids.
function shapeLease(row) {
  const {
    unit_number: unitNumber, unit_status: unitStatus, property_id: propertyId, property_name: propertyName,
    tenant_name: tenantName, tenant_email: tenantEmail, tenant_phone: tenantPhone, ...rest
  } = row;
  const out = camel(rest);
  if ('unit_number' in row) {
    out.unit = { id: row.unit_id, unitNumber, property: { id: propertyId, name: propertyName }, status: unitStatus };
    out.tenant = compact({ id: row.tenant_id, name: tenantName, email: tenantEmail, phone: tenantPhone });
  } else {
    out.unit = out.unitId;
    out.tenant = out.tenantId;
  }
  delete out.unitId;
  delete out.tenantId;
  return out;
}

const asDate = (v) => (v ? new Date(v) : v);

// What the billing rules (billing.js) need: real Date objects, including inside the renewal history
// (which is stored as JSON, where dates are text).
function toBillingLease(row) {
  return {
    id: row.id,
    unit: row.unit_id,
    tenant: row.tenant_id,
    status: row.status,
    startDate: row.start_date,
    endDate: row.end_date,
    rentAmount: row.rent_amount,
    rentPeriod: row.rent_period,
    depositAmount: row.deposit_amount,
    depositSettled: row.deposit_settled,
    paymentFrequency: row.payment_frequency,
    dueDay: row.due_day,
    billFrom: row.bill_from,
    activatedAt: row.activated_at,
    renewals: (row.renewals || []).map((r) => ({
      ...r,
      previousEndDate: asDate(r.previousEndDate),
      newEndDate: asDate(r.newEndDate),
      effectiveFrom: asDate(r.effectiveFrom),
      renewedAt: asDate(r.renewedAt),
    })),
  };
}

module.exports = { LEASE_SELECT, shapeLease, toBillingLease };
