const crypto = require('crypto');
const { pool, tx, filter, insert, update: updateRow, json } = require('../../db');
const ApiError = require('../../utils/ApiError');
const { parsePagination, buildMeta, likePattern } = require('../../utils/pagination');
const { round2 } = require('../../utils/money');
const { nextNumber } = require('../../utils/sequence');
const { startOfTodayUtc, addDaysUtc } = require('../../utils/dates');
const invoicesService = require('../invoices/invoices.service');
const { ACTIVE_STATUSES, checkTransition, disallowedFields } = require('./maintenance.rules');
const { REQUEST_SELECT, shapeRequest } = require('./maintenance.store');

async function tenantProfileFor(user, exec = pool) {
  return (await exec.query('SELECT id FROM tenants WHERE user_id = $1', [user.id])).rows[0] || null;
}

// Tenants only see their own requests; maintenance staff only see requests assigned to them.
// Anything else is reported as "not found" so ids can't be probed.
async function assertCanView(row, user, exec = pool) {
  if (user.role === 'tenant') {
    const profile = await tenantProfileFor(user, exec);
    if (!profile || !row.tenant_id || profile.id !== row.tenant_id) throw ApiError.notFound('Maintenance request not found');
  } else if (user.role === 'maintenance') {
    if (!row.assigned_to || row.assigned_to !== user.id) throw ApiError.notFound('Maintenance request not found');
  }
}

// The names of the people who wrote comments.
async function authorNames(rows) {
  const ids = [...new Set(rows.flatMap((r) => (r.comments || []).map((c) => c.author)).filter(Boolean))];
  if (!ids.length) return new Map();
  const { rows: users } = await pool.query('SELECT id, name FROM users WHERE id = ANY($1)', [ids]);
  return new Map(users.map((u) => [u.id, u.name]));
}

async function respond(id, user) {
  const row = (await pool.query(`${REQUEST_SELECT} WHERE m.id = $1`, [id])).rows[0];
  if (!row) throw ApiError.notFound('Maintenance request not found');
  return shapeRequest(row, { role: user.role, mode: 'detail', authors: await authorNames([row]) });
}

// Changes one request. The row is locked while fn runs, so two people editing at once take turns
// instead of one silently overwriting the other.
async function mutate(id, user, fn, { checkView = true } = {}) {
  await tx(async (client) => {
    const row = (await client.query('SELECT * FROM maintenance_requests WHERE id = $1 FOR UPDATE', [id])).rows[0];
    if (!row) throw ApiError.notFound('Maintenance request not found');
    if (checkView) await assertCanView(row, user, client);
    const cols = await fn(row, client);
    await updateRow('maintenance_requests', id, { ...cols, version: row.version + 1 }, client);
  });
  return respond(id, user);
}

// ---------- queries ----------

async function list(query, user) {
  const pg = parsePagination(query);
  const f = filter();
  for (const [key, column] of [['property', 'property_id'], ['unit', 'unit_id'], ['tenant', 'tenant_id'], ['priority', 'priority'], ['category', 'category']]) {
    if (query[key]) f.add(`m.${column} = ?`, query[key]);
  }
  if (user.role === 'maintenance') f.add('m.assigned_to = ?', user.id); // always scoped to their own work
  else if (query.assignedTo) f.add('m.assigned_to = ?', query.assignedTo);

  const wantsActive = query.open === 'true';
  if (wantsActive) f.add('m.status = ANY(?)', ACTIVE_STATUSES);
  else if (query.status) f.add('m.status = ?', query.status);
  if (query.unassigned === 'true' && user.role !== 'maintenance') {
    f.add('m.assigned_to IS NULL');
    if (!wantsActive && !query.status) f.add('m.status = ANY(?)', ACTIVE_STATUSES);
  }
  if (query.from) f.add('m.created_at >= ?', query.from);
  if (query.to) f.add('m.created_at <= ?', query.to);
  if (query.search) {
    const like = likePattern(query.search);
    f.add('(m.title ILIKE ? OR m.request_number ILIKE ?)', like, like);
  }

  const orders = {
    newest: 'm.created_at DESC, m.id',
    oldest: 'm.created_at ASC, m.id',
    priority: 'm.priority_rank DESC, m.created_at ASC, m.id', // most urgent first, oldest first within a level
  };
  const total = (await pool.query(`SELECT count(*) AS n FROM maintenance_requests m ${f.where()}`, f.params)).rows[0].n;
  const rows = (
    await pool.query(
      `${REQUEST_SELECT} ${f.where()} ORDER BY ${orders[query.sort || 'newest']} LIMIT $${f.params.length + 1} OFFSET $${f.params.length + 2}`,
      [...f.params, pg.limit, pg.skip]
    )
  ).rows;
  return { data: rows.map((r) => shapeRequest(r, { role: 'staff', mode: 'list' })), meta: buildMeta(pg, total) };
}

// Active maintenance staff, for the "assign to" list.
async function assignees() {
  const { rows } = await pool.query("SELECT id, name, email, phone FROM users WHERE role = 'maintenance' AND is_active ORDER BY lower(name), id");
  return rows.map((u) => ({ id: u.id, name: u.name, email: u.email, ...(u.phone ? { phone: u.phone } : {}) }));
}

// Tenant portal.
async function mine(user, query) {
  const pg = parsePagination(query);
  const profile = await tenantProfileFor(user);
  if (!profile) return { data: [], meta: buildMeta(pg, 0) };

  const f = filter();
  f.add('m.tenant_id = ?', profile.id);
  if (query.status) f.add('m.status = ?', query.status);
  const total = (await pool.query(`SELECT count(*) AS n FROM maintenance_requests m ${f.where()}`, f.params)).rows[0].n;
  const rows = (
    await pool.query(`${REQUEST_SELECT} ${f.where()} ORDER BY m.created_at DESC, m.id LIMIT $${f.params.length + 1} OFFSET $${f.params.length + 2}`, [
      ...f.params,
      pg.limit,
      pg.skip,
    ])
  ).rows;
  return { data: rows.map((r) => shapeRequest(r, { role: 'tenant', mode: 'tenantList' })), meta: buildMeta(pg, total) };
}

async function getById(id, user) {
  const row = (await pool.query('SELECT * FROM maintenance_requests WHERE id = $1', [id])).rows[0];
  if (!row) throw ApiError.notFound('Maintenance request not found');
  await assertCanView(row, user);
  return respond(id, user);
}

// ---------- creation ----------

async function resolveTenantContext(data, user, client) {
  const profile = await tenantProfileFor(user, client);
  if (!profile) throw ApiError.forbidden('Your account is not linked to a tenant profile');

  const leases = (await client.query("SELECT unit_id FROM leases WHERE tenant_id = $1 AND status = 'active'", [profile.id])).rows;
  if (!leases.length) throw ApiError.conflict('You have no active lease to raise a request for');

  let lease;
  if (data.unit) {
    lease = leases.find((l) => l.unit_id === data.unit);
    if (!lease) throw ApiError.badRequest('That unit is not part of one of your active leases');
  } else if (leases.length === 1) {
    [lease] = leases;
  } else {
    throw ApiError.badRequest('You have several active leases. Specify which unit this request is for.');
  }

  const unit = (await client.query('SELECT id, property_id FROM units WHERE id = $1', [lease.unit_id])).rows[0];
  return { property_id: unit.property_id, unit_id: unit.id, tenant_id: profile.id };
}

async function resolveStaffContext(data, client) {
  if (data.tenant && !(await client.query('SELECT 1 FROM tenants WHERE id = $1', [data.tenant])).rowCount) {
    throw ApiError.badRequest('Tenant does not exist');
  }

  if (data.unit) {
    const unit = (await client.query('SELECT id, property_id FROM units WHERE id = $1', [data.unit])).rows[0];
    if (!unit) throw ApiError.badRequest('Unit does not exist');
    if (data.property && unit.property_id !== data.property) {
      throw ApiError.badRequest('That unit does not belong to the given property');
    }
    let tenantId = data.tenant;
    if (!tenantId) {
      const lease = (await client.query("SELECT tenant_id FROM leases WHERE unit_id = $1 AND status = 'active' LIMIT 1", [unit.id])).rows[0];
      tenantId = lease ? lease.tenant_id : undefined;
    }
    return { property_id: unit.property_id, unit_id: unit.id, tenant_id: tenantId };
  }

  if (data.property) {
    if (!(await client.query('SELECT 1 FROM properties WHERE id = $1', [data.property])).rowCount) {
      throw ApiError.badRequest('Property does not exist');
    }
    if (data.tenant) throw ApiError.badRequest('A tenant can only be set on a request for a specific unit');
    return { property_id: data.property }; // common area
  }

  throw ApiError.badRequest('Provide a unit, or a property for a common-area request');
}

async function create(data, user) {
  const id = await tx(async (client) => {
    const context = user.role === 'tenant' ? await resolveTenantContext(data, user, client) : await resolveStaffContext(data, client);
    const now = new Date();
    const row = await insert(
      'maintenance_requests',
      {
        request_number: await nextNumber('MNT', now, client),
        ...context,
        title: data.title,
        description: data.description,
        category: data.category,
        priority: data.priority,
        permission_to_enter: data.permissionToEnter,
        access_notes: data.accessNotes,
        photos: data.photos ? json(data.photos) : undefined,
        source: user.role === 'tenant' ? 'tenant' : 'staff',
        reported_by: user.id,
        status: 'open',
        status_history: json([{ status: 'open', changedBy: user.id, changedAt: now }]),
      },
      client
    );
    return row.id;
  });
  return respond(id, user);
}

// ---------- editing ----------

async function update(id, data, user) {
  return mutate(id, user, (row) => {
    if (['closed', 'cancelled'].includes(row.status)) {
      throw ApiError.conflict(`A ${row.status} request can't be edited. Reopen it first.`);
    }
    const blocked = disallowedFields(user.role, Object.keys(data));
    if (blocked.length) throw ApiError.forbidden(`You can't edit: ${blocked.join(', ')}`);
    return {
      title: data.title,
      description: data.description,
      category: data.category,
      priority: data.priority,
      scheduled_for: data.scheduledFor,
      estimated_cost: data.estimatedCost,
      actual_cost: data.actualCost,
      resolution_notes: data.resolutionNotes,
      permission_to_enter: data.permissionToEnter,
      access_notes: data.accessNotes,
      photos: data.photos ? json(data.photos) : undefined,
    };
  });
}

async function assign(id, data, user) {
  return mutate(
    id,
    user,
    async (row, client) => {
      if (!ACTIVE_STATUSES.includes(row.status)) throw ApiError.conflict(`Can't assign a ${row.status} request`);

      const assignee = (await client.query('SELECT id, name, role, is_active FROM users WHERE id = $1', [data.assignedTo])).rows[0];
      if (!assignee || assignee.role !== 'maintenance' || !assignee.is_active) {
        throw ApiError.badRequest('assignedTo must be an active user with the "maintenance" role');
      }
      const status = row.status === 'open' ? 'assigned' : row.status;
      const entry = { status, changedBy: user.id, changedAt: new Date(), note: `Assigned to ${assignee.name}${data.note ? `: ${data.note}` : ''}` };
      return {
        assigned_to: assignee.id,
        assigned_at: new Date(),
        scheduled_for: data.scheduledFor,
        status,
        status_history: json([...row.status_history, entry]),
      };
    },
    { checkView: false }
  );
}

async function changeStatus(id, data, user) {
  return mutate(id, user, (row) => {
    const verdict = checkTransition(user.role, row.status, data.status);
    if (verdict === 'invalid') throw ApiError.conflict(`A request can't move from "${row.status}" to "${data.status}"`);
    if (verdict === 'forbidden') throw ApiError.forbidden(`You can't move a request from "${row.status}" to "${data.status}"`);
    if (data.status === 'assigned' && !row.assigned_to) {
      throw ApiError.badRequest('Use the assign action to give the request an assignee first');
    }

    const now = new Date();
    const cols = { status: data.status };
    if (data.status === 'open') {
      // Back to the queue (unassigned, or reopened): clear assignment and completion stamps.
      Object.assign(cols, { assigned_to: null, assigned_at: null, resolved_at: null, closed_at: null });
    }
    if (data.status === 'resolved') cols.resolved_at = now;
    if (data.status === 'closed') cols.closed_at = now;
    if (user.role !== 'tenant') {
      if (data.actualCost !== undefined) cols.actual_cost = data.actualCost;
      if (data.resolutionNotes !== undefined) cols.resolution_notes = data.resolutionNotes;
    }
    cols.status_history = json([...row.status_history, { status: data.status, changedBy: user.id, changedAt: now, note: data.note }]);
    return cols;
  });
}

async function addComment(id, data, user) {
  return mutate(id, user, (row) => {
    if (user.role === 'tenant' && ['closed', 'cancelled'].includes(row.status)) {
      throw ApiError.conflict('This request is closed. Reopen it if the problem is back.');
    }
    const comment = {
      id: crypto.randomUUID(),
      author: user.id,
      authorRole: user.role,
      message: data.message.trim(),
      internal: user.role === 'tenant' ? false : Boolean(data.internal),
      createdAt: new Date(),
    };
    return { comments: json([...row.comments, comment]) };
  });
}

// Bills the repair cost to the tenant as an ad hoc invoice on their lease.
async function chargeTenant(id, data, user) {
  let invoice = null;
  try {
    await tx(async (client) => {
      const row = (await client.query('SELECT * FROM maintenance_requests WHERE id = $1 FOR UPDATE', [id])).rows[0];
      if (!row) throw ApiError.notFound('Maintenance request not found');
      if (row.charged_invoice_id) throw ApiError.conflict('This request has already been charged to the tenant');
      if (!row.unit_id || !row.tenant_id) {
        throw ApiError.badRequest('Only requests for a specific unit with a known tenant can be charged');
      }
      if (!['resolved', 'closed'].includes(row.status)) throw ApiError.conflict('Charge the tenant after the work is resolved');

      const amount = round2(data.amount ?? row.actual_cost ?? 0);
      if (!(amount > 0)) throw ApiError.badRequest('Provide an amount, or record the actual cost first');

      const lease = (
        await client.query(
          "SELECT id FROM leases WHERE unit_id = $1 AND tenant_id = $2 AND status <> 'draft' ORDER BY start_date DESC LIMIT 1",
          [row.unit_id, row.tenant_id]
        )
      ).rows[0];
      if (!lease) throw ApiError.conflict('No lease found for this tenant and unit to invoice against');

      invoice = await invoicesService.createAdhoc(
        {
          lease: lease.id,
          lineItems: [{ description: data.description || `Maintenance ${row.request_number}: ${row.title}`, type: 'maintenance', amount }],
          dueDate: data.dueDate || addDaysUtc(startOfTodayUtc(), 14),
          notes: `Maintenance request ${row.request_number}`,
        },
        user
      );
      await updateRow('maintenance_requests', id, { charged_invoice_id: invoice.id, charged_amount: amount, version: row.version + 1 }, client);
    });
  } catch (err) {
    // Don't leave a bill the request doesn't know about.
    if (invoice) await invoicesService.voidInvoice(invoice.id, 'Could not link to maintenance request', user).catch(() => {});
    throw err;
  }
  return respond(id, user);
}

module.exports = { list, assignees, mine, getById, create, update, assign, changeStatus, addComment, chargeTenant };
