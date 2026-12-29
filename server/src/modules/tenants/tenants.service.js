const { pool, filter, insert, update: updateRow, camel, compact } = require('../../db');
const ApiError = require('../../utils/ApiError');
const { parsePagination, buildMeta, likePattern } = require('../../utils/pagination');
const { removeAllFor } = require('../attachments/attachments.cleanup');
const { startOfTodayUtc } = require('../../utils/dates');

// A tenant as the website sees it. `user` can be a ready { id, email, isActive } object; otherwise it is just the id.
function shapeTenant(row, user) {
  const { emergency_name: en, emergency_phone: ep, emergency_relation: er, user_email: _e, user_active: _a, ...rest } = row;
  const out = camel(rest);
  const emergency = compact({ name: en, phone: ep, relation: er });
  if (Object.keys(emergency).length) out.emergencyContact = emergency;
  out.user = user || out.userId;
  delete out.userId;
  if (!out.user) delete out.user;
  return out;
}

async function assertValidPortalUser(userId, excludeTenantId) {
  if (!userId) return;
  const { rows } = await pool.query('SELECT role FROM users WHERE id = $1', [userId]);
  if (!rows[0] || rows[0].role !== 'tenant') {
    throw ApiError.badRequest('user must be an existing user with the "tenant" role');
  }
  const taken = await pool.query('SELECT 1 FROM tenants WHERE user_id = $1 AND ($2::uuid IS NULL OR id <> $2) LIMIT 1', [userId, excludeTenantId || null]);
  if (taken.rowCount) throw ApiError.conflict('That user account is already linked to another tenant');
}

async function assertEmailFree(email, excludeTenantId) {
  if (!email) return;
  const taken = await pool.query('SELECT 1 FROM tenants WHERE email = $1 AND ($2::uuid IS NULL OR id <> $2) LIMIT 1', [email.toLowerCase().trim(), excludeTenantId || null]);
  if (taken.rowCount) throw ApiError.conflict('A tenant with this email already exists');
}

async function list(query) {
  const pg = parsePagination(query);
  const f = filter();
  if (query.isActive) f.add('is_active = ?', query.isActive === 'true');
  if (query.search) {
    const like = likePattern(query.search);
    f.add('(name ILIKE ? OR email ILIKE ? OR phone ILIKE ? OR id_number ILIKE ?)', like, like, like, like);
  }
  const total = (await pool.query(`SELECT count(*) AS n FROM tenants ${f.where()}`, f.params)).rows[0].n;
  const rows = (
    await pool.query(
      `SELECT * FROM tenants ${f.where()} ORDER BY lower(name), name, id LIMIT $${f.params.length + 1} OFFSET $${f.params.length + 2}`,
      [...f.params, pg.limit, pg.skip]
    )
  ).rows;

  // Each tenant's current lease (one query for the whole page), so the list can show their unit.
  const activeByTenant = new Map();
  if (rows.length) {
    const leases = (
      await pool.query(
        `SELECT l.id, l.tenant_id, l.end_date, l.rent_amount, u.id AS unit_id, u.unit_number, p.id AS property_id, p.name AS property_name
         FROM leases l JOIN units u ON u.id = l.unit_id JOIN properties p ON p.id = u.property_id
         WHERE l.tenant_id = ANY($1) AND l.status = 'active'
         ORDER BY l.start_date`,
        [rows.map((t) => t.id)]
      )
    ).rows;
    for (const l of leases) {
      if (activeByTenant.has(l.tenant_id)) continue;
      activeByTenant.set(l.tenant_id, {
        id: l.id,
        tenant: l.tenant_id,
        unit: { id: l.unit_id, unitNumber: l.unit_number, property: { id: l.property_id, name: l.property_name } },
        endDate: l.end_date,
        rentAmount: l.rent_amount,
      });
    }
  }

  // Unpaid money per tenant, across all their leases (ended ones too). Void invoices are left out.
  // Overdue means the same as on an invoice: the due date is before today.
  const dues = new Map();
  if (rows.length) {
    const sums = (
      await pool.query(
        `SELECT tenant_id, sum(balance) AS outstanding,
                coalesce(sum(balance) FILTER (WHERE due_date < $2), 0) AS overdue
         FROM invoices WHERE tenant_id = ANY($1) AND status IN ('open', 'partially_paid')
         GROUP BY tenant_id`,
        [rows.map((t) => t.id), startOfTodayUtc()]
      )
    ).rows;
    for (const s of sums) dues.set(s.tenant_id, s);
  }

  const data = rows.map((t) => ({
    ...shapeTenant(t),
    hasPortalLogin: Boolean(t.user_id),
    activeLease: activeByTenant.get(t.id) || null,
    outstanding: Number(dues.get(t.id)?.outstanding || 0),
    overdue: Number(dues.get(t.id)?.overdue || 0),
  }));
  return { data, meta: buildMeta(pg, total) };
}

async function getById(id) {
  const row = (
    await pool.query(
      `SELECT t.*, u.email AS user_email, u.is_active AS user_active
       FROM tenants t LEFT JOIN users u ON u.id = t.user_id WHERE t.id = $1`,
      [id]
    )
  ).rows[0];
  if (!row) throw ApiError.notFound('Tenant not found');

  const leaseRows = (
    await pool.query(
      `SELECT l.id, l.start_date, l.end_date, l.rent_amount, l.status, u.id AS unit_id, u.unit_number, p.id AS property_id, p.name AS property_name
       FROM leases l JOIN units u ON u.id = l.unit_id JOIN properties p ON p.id = u.property_id
       WHERE l.tenant_id = $1 ORDER BY l.start_date DESC`,
      [id]
    )
  ).rows;
  const leases = leaseRows.map((l) => ({
    id: l.id,
    unit: { id: l.unit_id, unitNumber: l.unit_number, property: { id: l.property_id, name: l.property_name } },
    startDate: l.start_date,
    endDate: l.end_date,
    rentAmount: l.rent_amount,
    status: l.status,
  }));

  const user = row.user_id ? { id: row.user_id, email: row.user_email, isActive: row.user_active } : undefined;
  return { ...shapeTenant(row, user), leases };
}

async function create(data) {
  await assertEmailFree(data.email);
  await assertValidPortalUser(data.user);
  const e = data.emergencyContact || {};
  const row = await insert('tenants', {
    name: data.name,
    email: data.email ? data.email.toLowerCase() : undefined,
    phone: data.phone,
    id_type: data.idType,
    id_number: data.idNumber,
    nationality: data.nationality,
    date_of_birth: data.dateOfBirth,
    emergency_name: e.name,
    emergency_phone: e.phone,
    emergency_relation: e.relation,
    notes: data.notes,
    user_id: data.user,
  });
  return shapeTenant(row);
}

async function update(id, data) {
  await assertEmailFree(data.email, id);
  await assertValidPortalUser(data.user, id);

  if (data.isActive === false) {
    const active = await pool.query("SELECT 1 FROM leases WHERE tenant_id = $1 AND status = 'active' LIMIT 1", [id]);
    if (active.rowCount) throw ApiError.conflict('Tenant has an active lease. Terminate it before deactivating the tenant.');
  }

  // undefined = leave as it is, null = clear it.
  const cols = {
    name: data.name,
    email: data.email === null ? null : data.email ? data.email.toLowerCase() : undefined,
    phone: data.phone,
    id_type: data.idType,
    id_number: data.idNumber,
    nationality: data.nationality,
    date_of_birth: data.dateOfBirth,
    notes: data.notes,
    user_id: data.user,
    is_active: data.isActive,
  };
  if (data.emergencyContact !== undefined) {
    // saved as a whole, like the address of a property
    const e = data.emergencyContact || {};
    cols.emergency_name = e.name ?? null;
    cols.emergency_phone = e.phone ?? null;
    cols.emergency_relation = e.relation ?? null;
  }

  const row = await updateRow('tenants', id, cols);
  if (!row) throw ApiError.notFound('Tenant not found');
  return shapeTenant(row);
}

async function remove(id) {
  if ((await pool.query('SELECT 1 FROM leases WHERE tenant_id = $1 LIMIT 1', [id])).rowCount) {
    throw ApiError.conflict('Tenant has lease history and cannot be deleted. Deactivate instead.');
  }
  if ((await pool.query('SELECT 1 FROM maintenance_requests WHERE tenant_id = $1 LIMIT 1', [id])).rowCount) {
    throw ApiError.conflict('Tenant has maintenance history and cannot be deleted. Deactivate instead.');
  }
  const { rowCount } = await pool.query('DELETE FROM tenants WHERE id = $1', [id]);
  if (!rowCount) throw ApiError.notFound('Tenant not found');
  await removeAllFor('tenant', id);
}

module.exports = { list, getById, create, update, remove };
