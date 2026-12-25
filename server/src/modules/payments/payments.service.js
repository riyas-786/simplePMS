const { pool, tx, filter, insert, update: updateRow } = require('../../db');
const ApiError = require('../../utils/ApiError');
const { parsePagination, buildMeta } = require('../../utils/pagination');
const { round2 } = require('../../utils/money');
const { nextNumber } = require('../../utils/sequence');
const { afterPayment, shapeInvoice } = require('../invoices/invoice.store');
const { PAYMENT_SELECT, shapePayment } = require('./payment.store');

async function list(query) {
  const pg = parsePagination(query);
  const f = filter();
  for (const [key, column] of [['invoice', 'invoice_id'], ['lease', 'lease_id'], ['tenant', 'tenant_id'], ['method', 'method'], ['status', 'status']]) {
    if (query[key]) f.add(`pm.${column} = ?`, query[key]);
  }
  if (query.from) f.add('pm.paid_at >= ?', query.from);
  if (query.to) f.add('pm.paid_at <= ?', query.to);

  const total = (await pool.query(`SELECT count(*) AS n FROM payments pm ${f.where()}`, f.params)).rows[0].n;
  const rows = (
    await pool.query(
      `${PAYMENT_SELECT} ${f.where()} ORDER BY pm.paid_at DESC, pm.created_at DESC, pm.id LIMIT $${f.params.length + 1} OFFSET $${f.params.length + 2}`,
      [...f.params, pg.limit, pg.skip]
    )
  ).rows;
  return { data: rows.map((r) => shapePayment(r)), meta: buildMeta(pg, total) };
}

// Tenant portal: the signed-in tenant's own completed payments.
async function mine(user, query) {
  const pg = parsePagination(query);
  const profile = (await pool.query('SELECT id FROM tenants WHERE user_id = $1', [user.id])).rows[0];
  if (!profile) return { data: [], meta: buildMeta(pg, 0) };

  const total = (await pool.query("SELECT count(*) AS n FROM payments WHERE tenant_id = $1 AND status = 'completed'", [profile.id])).rows[0].n;
  const rows = (
    await pool.query(`${PAYMENT_SELECT} WHERE pm.tenant_id = $1 AND pm.status = 'completed' ORDER BY pm.paid_at DESC, pm.id LIMIT $2 OFFSET $3`, [
      profile.id,
      pg.limit,
      pg.skip,
    ])
  ).rows;
  return { data: rows.map((r) => shapePayment(r)), meta: buildMeta(pg, total) };
}

async function getById(id, user) {
  const row = (await pool.query(`${PAYMENT_SELECT} WHERE pm.id = $1`, [id])).rows[0];
  if (!row) throw ApiError.notFound('Payment not found');

  if (user.role === 'tenant') {
    const profile = (await pool.query('SELECT id FROM tenants WHERE user_id = $1', [user.id])).rows[0];
    if (!profile || profile.id !== row.tenant_id || row.status !== 'completed') throw ApiError.notFound('Payment not found');
  }
  return shapePayment(row, { withRecorder: true });
}

async function record(data, user) {
  return tx(async (client) => {
    // The invoice is locked until this transaction ends, so two payments at the same moment take turns:
    // the second one sees the balance the first one left, and can never overspend it.
    const invoice = (await client.query('SELECT * FROM invoices WHERE id = $1 FOR UPDATE', [data.invoice])).rows[0];
    if (!invoice) throw ApiError.notFound('Invoice not found');
    if (invoice.status === 'void') throw ApiError.conflict('Cannot record a payment against a void invoice');
    if (invoice.status === 'paid') throw ApiError.conflict('Invoice is already fully paid');

    const amount = round2(data.amount);
    if (amount > invoice.balance) {
      throw ApiError.badRequest(`Payment (${amount}) exceeds the outstanding balance (${invoice.balance})`);
    }

    const paidAt = data.paidAt || new Date();
    if (paidAt > new Date()) throw ApiError.badRequest('paidAt cannot be in the future');

    const receiptNumber = await nextNumber('REC', paidAt, client);
    const payment = await insert(
      'payments',
      {
        receipt_number: receiptNumber,
        invoice_id: invoice.id,
        lease_id: invoice.lease_id,
        tenant_id: invoice.tenant_id,
        amount,
        method: data.method,
        paid_at: paidAt,
        reference: data.reference,
        notes: data.notes,
        recorded_by: user.id,
      },
      client
    );
    const updated = await updateRow('invoices', invoice.id, afterPayment(invoice, amount), client);
    return { payment: shapePayment(payment), invoice: shapeInvoice(updated) };
  });
}

async function reverse(id, reason, user) {
  return tx(async (client) => {
    const payment = (await client.query('SELECT * FROM payments WHERE id = $1 FOR UPDATE', [id])).rows[0];
    if (!payment) throw ApiError.notFound('Payment not found');
    if (payment.status !== 'completed') throw ApiError.conflict('Payment is already reversed');

    const invoice = (await client.query('SELECT * FROM invoices WHERE id = $1 FOR UPDATE', [payment.invoice_id])).rows[0];
    if (!invoice || !['open', 'partially_paid', 'paid'].includes(invoice.status) || invoice.amount_paid < payment.amount) {
      throw ApiError.conflict('Could not update the invoice for this reversal');
    }

    const reversed = await updateRow(
      'payments',
      id,
      { status: 'reversed', reversed_at: new Date(), reversed_by: user.id, reversal_reason: reason },
      client
    );
    const updated = await updateRow('invoices', invoice.id, afterPayment(invoice, -payment.amount), client);
    return { payment: shapePayment(reversed), invoice: shapeInvoice(updated) };
  });
}

module.exports = { list, mine, getById, record, reverse };
