const { pool, tx, filter, insert, update: updateRow, json } = require('../../db');
const ApiError = require('../../utils/ApiError');
const { parsePagination, buildMeta } = require('../../utils/pagination');
const { DAY_MS, startOfTodayUtc } = require('../../utils/dates');
const invoicesService = require('../invoices/invoices.service');
const { removeAllFor } = require('../attachments/attachments.cleanup');
const { LEASE_SELECT, shapeLease, toBillingLease } = require('./leases.store');

// Which fields may still be edited, by lease status. Rent/date changes on a live
// lease go through renew(); ending it goes through terminate().
const EDITABLE = {
  draft: ['tenant', 'startDate', 'endDate', 'rentAmount', 'rentPeriod', 'depositAmount', 'paymentFrequency', 'dueDay', 'documents', 'notes'],
  active: ['dueDay', 'documents', 'notes'],
  expired: ['documents', 'notes'],
  terminated: ['documents', 'notes'],
};

async function assertNoOverlap(exec, unitId, start, end, excludeId) {
  const { rows } = await exec.query(
    `SELECT status FROM leases
     WHERE unit_id = $1 AND status IN ('draft', 'active') AND start_date <= $3 AND end_date >= $2
       AND ($4::uuid IS NULL OR id <> $4)
     LIMIT 1`,
    [unitId, start, end, excludeId || null]
  );
  if (rows[0]) throw ApiError.conflict(`Dates overlap with an existing ${rows[0].status} lease for this unit`);
}

async function assertUsableTenant(exec, tenantId) {
  const { rows } = await exec.query('SELECT is_active FROM tenants WHERE id = $1', [tenantId]);
  if (!rows[0] || !rows[0].is_active) throw ApiError.badRequest('Tenant does not exist or is inactive');
}

// The plain lease row. With lock = true nobody else can change it until the transaction ends.
async function getRow(id, exec = pool, lock = false) {
  const { rows } = await exec.query(`SELECT * FROM leases WHERE id = $1${lock ? ' FOR UPDATE' : ''}`, [id]);
  if (!rows[0]) throw ApiError.notFound('Lease not found');
  return rows[0];
}

async function populated(id, exec = pool) {
  const { rows } = await exec.query(`${LEASE_SELECT} WHERE l.id = $1`, [id]);
  return rows[0] ? shapeLease(rows[0]) : null;
}

// Billing side effects must never fail a lease action; the daily job catches up anyway.
async function safely(label, fn) {
  try {
    await fn();
  } catch (err) {
    console.error(`[billing] ${label} failed:`, err);
  }
}

async function tenantProfileFor(user) {
  return (await pool.query('SELECT id FROM tenants WHERE user_id = $1', [user.id])).rows[0] || null;
}

// Keeps the upload date of a document that was already there.
function withUploadDates(documents, existing = []) {
  return documents.map((d) => {
    const old = existing.find((e) => e.name === d.name && e.url === d.url);
    return { name: d.name, url: d.url, uploadedAt: old && old.uploadedAt ? old.uploadedAt : new Date().toISOString() };
  });
}

async function list(query) {
  const pg = parsePagination(query);
  const f = filter();
  if (query.unit) f.add('l.unit_id = ?', query.unit);
  if (query.tenant) f.add('l.tenant_id = ?', query.tenant);
  if (query.expiringInDays) {
    const today = startOfTodayUtc();
    f.add("l.status = 'active'");
    f.add('l.end_date >= ? AND l.end_date <= ?', today, new Date(today.getTime() + query.expiringInDays * DAY_MS));
  } else if (query.status) {
    f.add('l.status = ?', query.status);
  }
  const total = (await pool.query(`SELECT count(*) AS n FROM leases l ${f.where()}`, f.params)).rows[0].n;
  const rows = (
    await pool.query(`${LEASE_SELECT} ${f.where()} ORDER BY l.end_date, l.id LIMIT $${f.params.length + 1} OFFSET $${f.params.length + 2}`, [
      ...f.params,
      pg.limit,
      pg.skip,
    ])
  ).rows;
  return { data: rows.map(shapeLease), meta: buildMeta(pg, total) };
}

// For the tenant portal: only the signed-in tenant's own leases.
async function mine(actingUser) {
  const profile = await tenantProfileFor(actingUser);
  if (!profile) return { data: [] };
  const rows = (await pool.query(`${LEASE_SELECT} WHERE l.tenant_id = $1 ORDER BY l.start_date DESC`, [profile.id])).rows;
  return { data: rows.map(shapeLease) };
}

async function getById(id, actingUser) {
  const lease = await populated(id);
  if (!lease) throw ApiError.notFound('Lease not found');
  if (actingUser.role === 'tenant') {
    const profile = await tenantProfileFor(actingUser);
    if (!profile || profile.id !== lease.tenant.id) throw ApiError.notFound('Lease not found');
  }
  return lease;
}

async function create(data, actingUser) {
  const id = await tx(async (client) => {
    // Locking the unit makes two people creating leases for it at the same moment take turns.
    const unit = (await client.query('SELECT * FROM units WHERE id = $1 FOR UPDATE', [data.unit])).rows[0];
    if (!unit) throw ApiError.badRequest('Unit does not exist');
    await assertUsableTenant(client, data.tenant);
    await assertNoOverlap(client, unit.id, data.startDate, data.endDate);

    const row = await insert(
      'leases',
      {
        unit_id: unit.id,
        tenant_id: data.tenant,
        start_date: data.startDate,
        end_date: data.endDate,
        // Left blank, the lease takes the unit's rent and what it is per. A rent typed in without saying is a monthly rent.
        rent_amount: data.rentAmount ?? unit.rent_amount,
        rent_period: data.rentPeriod ?? (data.rentAmount === undefined ? unit.rent_period : 'monthly'),
        deposit_amount: data.depositAmount ?? unit.deposit_amount,
        payment_frequency: data.paymentFrequency,
        due_day: data.dueDay,
        documents: data.documents ? json(withUploadDates(data.documents)) : undefined,
        notes: data.notes,
        status: 'draft',
        created_by: actingUser.id,
      },
      client
    );
    return row.id;
  });
  return populated(id);
}

async function update(id, data) {
  await tx(async (client) => {
    const lease = await getRow(id, client, true);

    const disallowed = Object.keys(data).filter((k) => !EDITABLE[lease.status].includes(k));
    if (disallowed.length) {
      throw ApiError.badRequest(`Fields not editable on a ${lease.status} lease: ${disallowed.join(', ')}`);
    }
    if (data.tenant) await assertUsableTenant(client, data.tenant);

    const start = data.startDate || lease.start_date;
    const end = data.endDate || lease.end_date;
    if (end <= start) throw ApiError.badRequest('endDate must be after startDate');
    if (data.startDate || data.endDate) {
      await client.query('SELECT 1 FROM units WHERE id = $1 FOR UPDATE', [lease.unit_id]);
      await assertNoOverlap(client, lease.unit_id, start, end, id);
    }

    await updateRow(
      'leases',
      id,
      {
        tenant_id: data.tenant,
        start_date: data.startDate,
        end_date: data.endDate,
        rent_amount: data.rentAmount,
        rent_period: data.rentPeriod,
        deposit_amount: data.depositAmount,
        payment_frequency: data.paymentFrequency,
        due_day: data.dueDay,
        documents: data.documents ? json(withUploadDates(data.documents, lease.documents)) : undefined,
        notes: data.notes,
      },
      client
    );
  });
  return populated(id);
}

async function remove(id) {
  const lease = await getRow(id);
  if (lease.status !== 'draft') {
    throw ApiError.conflict('Only draft leases can be deleted. Terminate an active lease instead.');
  }
  await pool.query('DELETE FROM leases WHERE id = $1', [id]);
  await removeAllFor('lease', id);
}

async function activate(id) {
  const row = await tx(async (client) => {
    const lease = await getRow(id, client, true);
    if (lease.status !== 'draft') throw ApiError.conflict(`Only draft leases can be activated (this one is ${lease.status})`);
    if (lease.end_date < startOfTodayUtc()) throw ApiError.conflict('Lease end date has already passed');

    const unit = (await client.query('SELECT * FROM units WHERE id = $1 FOR UPDATE', [lease.unit_id])).rows[0];
    if (!unit) throw ApiError.badRequest('Unit no longer exists');
    if (unit.status !== 'vacant') {
      throw ApiError.conflict(`Unit must be vacant to activate a lease (currently ${unit.status})`);
    }

    // The database refuses a second active lease on the unit. If anything below fails, nothing is saved.
    const active = await updateRow('leases', id, { status: 'active', activated_at: new Date() }, client);
    await client.query("UPDATE units SET status = 'occupied' WHERE id = $1", [unit.id]);
    return active;
  });
  await safely('invoice generation on activation', () => invoicesService.generateForLease(toBillingLease(row)));
  return populated(id);
}

async function terminate(id, data) {
  const row = await tx(async (client) => {
    const lease = await getRow(id, client, true);
    if (lease.status !== 'active') throw ApiError.conflict('Only active leases can be terminated');

    const date = data.terminationDate || startOfTodayUtc();
    if (date < lease.start_date) throw ApiError.badRequest('terminationDate cannot be before the lease start date');

    const ended = await updateRow(
      'leases',
      id,
      { status: 'terminated', terminated_at: date, termination_reason: data.reason },
      client
    );
    await client.query("UPDATE units SET status = 'vacant' WHERE id = $1 AND status = 'occupied'", [lease.unit_id]);
    return { ended, date };
  });
  await safely('voiding future invoices', () => invoicesService.voidFutureInvoices(toBillingLease(row.ended), row.date));
  return populated(id);
}

async function renew(id, data, actingUser) {
  const row = await tx(async (client) => {
    const lease = await getRow(id, client, true);
    if (lease.status !== 'active') {
      throw ApiError.conflict('Only active leases can be renewed. Create a new lease for an expired one.');
    }
    if (data.newEndDate <= lease.end_date) throw ApiError.badRequest('newEndDate must be after the current end date');

    await client.query('SELECT 1 FROM units WHERE id = $1 FOR UPDATE', [lease.unit_id]);
    await assertNoOverlap(client, lease.unit_id, lease.start_date, data.newEndDate, id);

    const renewal = {
      previousEndDate: lease.end_date,
      newEndDate: data.newEndDate,
      previousRentAmount: lease.rent_amount,
      newRentAmount: data.newRentAmount ?? lease.rent_amount,
      effectiveFrom: new Date(lease.end_date.getTime() + DAY_MS),
      renewedAt: new Date(),
      renewedBy: actingUser.id,
    };
    return updateRow(
      'leases',
      id,
      {
        end_date: data.newEndDate,
        rent_amount: data.newRentAmount,
        renewals: json([...(lease.renewals || []), renewal]),
      },
      client
    );
  });
  await safely('invoice generation on renewal', () => invoicesService.generateForLease(toBillingLease(row)));
  return populated(id);
}

// Run daily by the scheduler: active leases past their end date become expired.
async function expireDue() {
  return tx(async (client) => {
    const { rows } = await client.query(
      "UPDATE leases SET status = 'expired' WHERE status = 'active' AND end_date < $1 RETURNING unit_id",
      [startOfTodayUtc()]
    );
    if (rows.length) {
      await client.query("UPDATE units SET status = 'vacant' WHERE id = ANY($1) AND status = 'occupied'", [rows.map((r) => r.unit_id)]);
    }
    return rows.length;
  });
}

module.exports = { list, mine, getById, create, update, remove, activate, terminate, renew, expireDue };
