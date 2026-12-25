const { pool, tx, filter, update: updateRow, json } = require('../../db');
const ApiError = require('../../utils/ApiError');
const { parsePagination, buildMeta, likePattern } = require('../../utils/pagination');
const { round2 } = require('../../utils/money');
const { nextNumber } = require('../../utils/sequence');
const { startOfTodayUtc, startOfDayUtc, addDaysUtc, isoDate } = require('../../utils/dates');
const { getSettings } = require('../settings/settings.service');
const { toBillingLease } = require('../leases/leases.store');
const { PAYMENT_SELECT, shapePayment } = require('../payments/payment.store');
const { periodsToBill, lateFeeAmount } = require('./billing');
const { PAYABLE, INVOICE_SELECT, statusFor, shapeInvoice } = require('./invoice.store');

async function tenantProfileFor(user) {
  return (await pool.query('SELECT id FROM tenants WHERE user_id = $1', [user.id])).rows[0] || null;
}

// ---------- queries ----------

async function list(query) {
  const pg = parsePagination(query);
  const f = filter();
  for (const [key, column] of [['lease', 'lease_id'], ['tenant', 'tenant_id'], ['unit', 'unit_id'], ['type', 'type']]) {
    if (query[key]) f.add(`i.${column} = ?`, query[key]);
  }
  const overdue = query.overdue === 'true';
  if (overdue) {
    f.add("i.status IN ('open', 'partially_paid') AND i.due_date < ?", startOfTodayUtc());
  } else if (query.status) {
    f.add('i.status = ?', query.status);
  }
  if (query.dueFrom) f.add('i.due_date >= ?', query.dueFrom);
  if (query.dueTo) f.add('i.due_date <= ?', query.dueTo);
  if (query.search) f.add('i.invoice_number ILIKE ?', likePattern(query.search));

  const total = (await pool.query(`SELECT count(*) AS n FROM invoices i ${f.where()}`, f.params)).rows[0].n;
  const rows = (
    await pool.query(
      `${INVOICE_SELECT} ${f.where()} ORDER BY i.due_date ${overdue ? 'ASC' : 'DESC'}, i.id LIMIT $${f.params.length + 1} OFFSET $${f.params.length + 2}`,
      [...f.params, pg.limit, pg.skip]
    )
  ).rows;
  return { data: rows.map(shapeInvoice), meta: buildMeta(pg, total) };
}

// Tenant portal: the signed-in tenant's own invoices (void ones are hidden).
async function mine(user, query) {
  const pg = parsePagination(query);
  const profile = await tenantProfileFor(user);
  if (!profile) return { data: [], meta: buildMeta(pg, 0) };

  const total = (await pool.query("SELECT count(*) AS n FROM invoices WHERE tenant_id = $1 AND status <> 'void'", [profile.id])).rows[0].n;
  const rows = (
    await pool.query(`${INVOICE_SELECT} WHERE i.tenant_id = $1 AND i.status <> 'void' ORDER BY i.due_date DESC, i.id LIMIT $2 OFFSET $3`, [
      profile.id,
      pg.limit,
      pg.skip,
    ])
  ).rows;
  return { data: rows.map(shapeInvoice), meta: buildMeta(pg, total) };
}

async function getById(id, user) {
  const row = (await pool.query(`${INVOICE_SELECT} WHERE i.id = $1`, [id])).rows[0];
  if (!row) throw ApiError.notFound('Invoice not found');

  const onlyCompleted = user.role === 'tenant';
  if (onlyCompleted) {
    const profile = await tenantProfileFor(user);
    if (!profile || profile.id !== row.tenant_id || row.status === 'void') throw ApiError.notFound('Invoice not found');
  }
  const payments = (
    await pool.query(`${PAYMENT_SELECT} WHERE pm.invoice_id = $1 ${onlyCompleted ? "AND pm.status = 'completed'" : ''} ORDER BY pm.paid_at, pm.id`, [id])
  ).rows;
  // The payments inside an invoice show plain ids, not the invoice again.
  return {
    ...shapeInvoice(row),
    payments: payments.map((p) => {
      const out = shapePayment(p);
      out.invoice = p.invoice_id;
      if (p.tenant_id) out.tenant = p.tenant_id;
      return out;
    }),
  };
}

// ---------- creation ----------

function checkLineItems(lineItems) {
  for (const item of lineItems) {
    const bad = item.type === 'discount' ? item.amount >= 0 : item.amount <= 0;
    if (bad) throw ApiError.badRequest(`Invalid amount for "${item.description}"`);
  }
}

// `lease` only needs { id, unit, tenant }. Returns the new invoice row, or null when an invoice with this
// generationKey already exists (nothing is saved and the invoice number is not used up).
async function newInvoice({ lease, type, periodStart, periodEnd, dueDate, lineItems, generationKey, notes, createdBy }) {
  checkLineItems(lineItems);
  const issueDate = startOfTodayUtc();
  const items = lineItems.map((i) => ({ description: i.description.trim(), type: i.type || 'other', amount: i.amount }));
  const total = round2(items.reduce((sum, i) => sum + i.amount, 0));

  try {
    return await tx(async (client) => {
      const invoiceNumber = await nextNumber('INV', issueDate, client);
      const { rows } = await client.query(
        `INSERT INTO invoices (invoice_number, lease_id, unit_id, tenant_id, type, period_start, period_end, issue_date, due_date,
                               line_items, total, amount_paid, balance, status, generation_key, notes, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 0, $11, $12, $13, $14, $15)
         ON CONFLICT (generation_key) WHERE generation_key IS NOT NULL DO NOTHING
         RETURNING *`,
        [
          invoiceNumber, lease.id, lease.unit, lease.tenant, type, periodStart || null, periodEnd || null, issueDate, dueDate,
          json(items), total, statusFor(total, 0), generationKey || null, notes ? notes.trim() : null, createdBy || null,
        ]
      );
      if (!rows[0]) {
        const skip = new Error('already exists');
        skip.skipInvoice = true;
        throw skip; // rolls back, so the number is given back
      }
      return rows[0];
    });
  } catch (err) {
    if (err.skipInvoice) return null;
    throw err;
  }
}

// Creates the invoice unless one with this key already exists. Safe to call repeatedly.
async function createIfMissing(key, payload) {
  if ((await pool.query('SELECT 1 FROM invoices WHERE generation_key = $1', [key])).rowCount) return 0;
  return (await newInvoice({ ...payload, generationKey: key })) ? 1 : 0;
}

async function createAdhoc(data, user) {
  const lease = (await pool.query('SELECT id, unit_id, tenant_id, status FROM leases WHERE id = $1', [data.lease])).rows[0];
  if (!lease) throw ApiError.badRequest('Lease does not exist');
  if (lease.status === 'draft') throw ApiError.badRequest('Cannot invoice a draft lease. Activate it first.');

  const row = await newInvoice({
    lease: { id: lease.id, unit: lease.unit_id, tenant: lease.tenant_id },
    type: 'adhoc',
    periodStart: data.periodStart,
    periodEnd: data.periodEnd,
    dueDate: data.dueDate,
    lineItems: data.lineItems,
    notes: data.notes,
    createdBy: user.id,
  });
  return shapeInvoice((await pool.query(`${INVOICE_SELECT} WHERE i.id = $1`, [row.id])).rows[0]);
}

// ---------- editing / voiding ----------

async function update(id, data) {
  const id2 = await tx(async (client) => {
    // Locked: a payment landing while this edit is being saved has to wait its turn.
    const invoice = (await client.query('SELECT * FROM invoices WHERE id = $1 FOR UPDATE', [id])).rows[0];
    if (!invoice) throw ApiError.notFound('Invoice not found');
    if (invoice.status === 'void') throw ApiError.conflict('Void invoices cannot be edited');

    const cols = { due_date: data.dueDate, notes: data.notes };
    if (data.lineItems) {
      checkLineItems(data.lineItems);
      const items = data.lineItems.map((i) => ({ description: i.description.trim(), type: i.type || 'other', amount: i.amount }));
      const total = round2(items.reduce((sum, i) => sum + i.amount, 0));
      if (total < invoice.amount_paid) {
        throw ApiError.badRequest(`New total (${total}) cannot be less than the amount already paid (${invoice.amount_paid})`);
      }
      cols.line_items = json(items);
      cols.total = total;
      cols.balance = round2(total - invoice.amount_paid);
      cols.status = statusFor(total, invoice.amount_paid);
    }
    await updateRow('invoices', id, cols, client);
    return id;
  });
  return shapeInvoice((await pool.query(`${INVOICE_SELECT} WHERE i.id = $1`, [id2])).rows[0]);
}

async function voidInvoice(id, reason, user) {
  const { rows } = await pool.query(
    `UPDATE invoices
     SET status = 'void', balance = 0, voided_at = now(), void_reason = $2, voided_by = $3,
         generation_key = NULL  -- lets a corrected invoice be regenerated for the same period
     WHERE id = $1 AND status IN ('open', 'partially_paid') AND amount_paid = 0
     RETURNING id`,
    [id, reason, user.id]
  );
  if (rows[0]) return shapeInvoice((await pool.query(`${INVOICE_SELECT} WHERE i.id = $1`, [id])).rows[0]);

  const invoice = (await pool.query('SELECT status FROM invoices WHERE id = $1', [id])).rows[0];
  if (!invoice) throw ApiError.notFound('Invoice not found');
  if (invoice.status === 'void') throw ApiError.conflict('Invoice is already void');
  throw ApiError.conflict('Invoice has payments. Reverse them first, then void the invoice.');
}

// Called when a lease is terminated: cancels untouched rent invoices for periods that start after it ended.
async function voidFutureInvoices(lease, terminationDate) {
  const { rowCount } = await pool.query(
    `UPDATE invoices
     SET status = 'void', balance = 0, voided_at = now(), void_reason = 'Lease terminated', generation_key = NULL
     WHERE lease_id = $1 AND type = 'rent' AND status = 'open' AND amount_paid = 0 AND period_start > $2`,
    [lease.id, terminationDate]
  );
  return rowCount;
}

// ---------- generation (daily job + on lease activation/renewal) ----------

// `lease` is the shape from toBillingLease().
async function generateForLease(lease) {
  const settings = await getSettings();
  const today = startOfTodayUtc();
  const horizon = addDaysUtc(today, settings.billing.invoiceLeadDays);
  const notBefore = startOfDayUtc(lease.billFrom || lease.activatedAt || lease.startDate);
  let created = 0;

  if (lease.depositAmount > 0 && !lease.depositSettled) {
    created += await createIfMissing(`deposit:${lease.id}`, {
      lease,
      type: 'deposit',
      dueDate: lease.startDate > today ? lease.startDate : today,
      lineItems: [{ description: 'Security deposit', type: 'deposit', amount: lease.depositAmount }],
    });
  }

  for (const p of periodsToBill(lease, { horizon, notBefore })) {
    if (p.amount <= 0) continue;
    created += await createIfMissing(`rent:${lease.id}:${isoDate(p.periodStart)}`, {
      lease,
      type: 'rent',
      periodStart: p.periodStart,
      periodEnd: p.periodEnd,
      dueDate: p.dueDate,
      lineItems: [
        {
          description: `Rent ${isoDate(p.periodStart)} to ${isoDate(p.periodEnd)}${p.prorated ? ' (prorated)' : ''}`,
          type: 'rent',
          amount: p.amount,
        },
      ],
    });
  }
  return created;
}

async function generateAll() {
  const { rows } = await pool.query("SELECT * FROM leases WHERE status = 'active' ORDER BY created_at, id");
  let created = 0;
  for (const row of rows) {
    try {
      created += await generateForLease(toBillingLease(row));
    } catch (err) {
      console.error(`[billing] invoice generation failed for lease ${row.id}:`, err);
    }
  }
  return { leases: rows.length, created };
}

// Manual trigger for admins/accountants.
async function generate({ lease: leaseId }) {
  if (!leaseId) return generateAll();
  const row = (await pool.query('SELECT * FROM leases WHERE id = $1', [leaseId])).rows[0];
  if (!row) throw ApiError.notFound('Lease not found');
  if (row.status !== 'active') throw ApiError.conflict('Invoices are only generated for active leases');
  return { leases: 1, created: await generateForLease(toBillingLease(row)) };
}

// ---------- late fees (daily job) ----------

async function applyLateFees() {
  const { billing } = await getSettings();
  const rule = billing.lateFee;
  if (!rule.enabled || !(rule.value > 0)) return 0;

  const cutoff = addDaysUtc(startOfTodayUtc(), -rule.graceDays);
  const { rows: candidates } = await pool.query(
    "SELECT id, line_items FROM invoices WHERE type = 'rent' AND status IN ('open', 'partially_paid') AND late_fee_applied_at IS NULL AND due_date < $1",
    [cutoff]
  );

  let applied = 0;
  for (const invoice of candidates) {
    const rentSubtotal = invoice.line_items.filter((i) => i.type === 'rent').reduce((s, i) => s + i.amount, 0);
    const fee = lateFeeAmount(rule, rentSubtotal);
    if (fee <= 0) continue;

    // One statement: the fee, the new total and the new balance change together, and only if still unpaid and not charged yet.
    const result = await pool.query(
      `UPDATE invoices
       SET line_items = line_items || jsonb_build_array(jsonb_build_object('description', 'Late fee', 'type', 'late_fee', 'amount', $2::numeric)),
           total = total + $2,
           balance = total + $2 - amount_paid,
           status = CASE WHEN amount_paid > 0 THEN 'partially_paid' ELSE 'open' END,
           late_fee_applied_at = now()
       WHERE id = $1 AND late_fee_applied_at IS NULL AND status IN ('open', 'partially_paid')`,
      [invoice.id, fee]
    );
    if (result.rowCount) applied += 1;
  }
  return applied;
}

module.exports = {
  list,
  mine,
  getById,
  createAdhoc,
  update,
  voidInvoice,
  voidFutureInvoices,
  generateForLease,
  generateAll,
  generate,
  applyLateFees,
};
