const { pool } = require('../../db');
const ApiError = require('../../utils/ApiError');
const { round2 } = require('../../utils/money');
const { DAY_MS, startOfTodayUtc, startOfDayUtc, endOfDayUtc, addDaysUtc } = require('../../utils/dates');
const { getSettings } = require('../settings/settings.service');
const { ACTIVE_STATUSES } = require('../maintenance/maintenance.rules');
const { MAINTENANCE_STATUSES, MAINTENANCE_CATEGORIES, MAINTENANCE_PRIORITIES } = require('../../db/enums');
const logic = require('./reports.logic');

const PAYABLE = ['open', 'partially_paid'];

const one = async (sql, params = []) => (await pool.query(sql, params)).rows[0];
const count = async (sql, params = []) => (await one(sql, params)).n;

function resolveRange(query, defaultFrom, today) {
  const from = startOfDayUtc(query.from || defaultFrom);
  const to = endOfDayUtc(query.to || today);
  if (to < from) throw ApiError.badRequest('"to" cannot be before "from"');
  if (to - from > 5 * 366 * DAY_MS) throw ApiError.badRequest('The date range cannot exceed 5 years');
  return { from, to };
}

// ---------- dashboard ----------

async function dashboard() {
  const today = startOfTodayUtc();
  const y = today.getUTCFullYear();
  const m = today.getUTCMonth();
  const monthStart = new Date(Date.UTC(y, m, 1));
  const nextMonthStart = new Date(Date.UTC(y, m + 1, 1));
  const prevMonthStart = new Date(Date.UTC(y, m - 1, 1));
  const expiring = (days) =>
    count("SELECT count(*) AS n FROM leases WHERE status = 'active' AND end_date >= $1 AND end_date <= $2", [today, addDaysUtc(today, days)]);
  const active = (extra = '') => count(`SELECT count(*) AS n FROM maintenance_requests WHERE status = ANY($1) ${extra}`, [ACTIVE_STATUSES]);

  const [
    settings, unitRows, rentRoll, receivable, collectionRows, due,
    properties, tenants, activeLeases, exp30, exp60, exp90,
    mOpen, mUrgent, mUnassigned, mInProgress,
  ] = await Promise.all([
    getSettings(),
    pool.query('SELECT status, count(*) AS count, coalesce(sum(monthly_rent(rent_amount, rent_period)), 0) AS rent FROM units GROUP BY status').then((r) => r.rows),
    one("SELECT coalesce(sum(monthly_rent(rent_amount, rent_period)), 0) AS rent FROM leases WHERE status = 'active'"),
    one(
      `SELECT coalesce(sum(balance), 0) AS outstanding, count(*) AS count,
              coalesce(sum(balance) FILTER (WHERE due_date < $2), 0) AS overdue_amount,
              count(*) FILTER (WHERE due_date < $2) AS overdue_count
       FROM invoices WHERE status = ANY($1)`,
      [PAYABLE, today]
    ),
    pool
      .query(
        `SELECT CASE WHEN paid_at >= $1 THEN 'thisMonth' ELSE 'lastMonth' END AS bucket, sum(amount) AS amount
         FROM payments WHERE status = 'completed' AND paid_at >= $2 AND paid_at < $3 GROUP BY 1`,
        [monthStart, prevMonthStart, nextMonthStart]
      )
      .then((r) => r.rows),
    one(
      `SELECT coalesce(sum(total), 0) AS billed, coalesce(sum(amount_paid), 0) AS collected
       FROM invoices WHERE type = 'rent' AND status <> 'void' AND due_date >= $1 AND due_date < $2`,
      [monthStart, nextMonthStart]
    ),
    count('SELECT count(*) AS n FROM properties WHERE is_active'),
    count('SELECT count(*) AS n FROM tenants WHERE is_active'),
    count("SELECT count(*) AS n FROM leases WHERE status = 'active'"),
    expiring(30),
    expiring(60),
    expiring(90),
    active(),
    active("AND priority = 'urgent'"),
    active('AND assigned_to IS NULL'),
    count("SELECT count(*) AS n FROM maintenance_requests WHERE status = 'in_progress'"),
  ]);

  const unit = Object.fromEntries(unitRows.map((r) => [r.status, r]));
  const unitCount = (s) => (unit[s] ? unit[s].count : 0);
  const totalUnits = unitRows.reduce((s, r) => s + r.count, 0);
  const collected = Object.fromEntries(collectionRows.map((r) => [r.bucket, r.amount]));

  return {
    generatedAt: new Date(),
    currency: settings.currency,
    portfolio: {
      properties,
      tenants,
      units: { total: totalUnits, occupied: unitCount('occupied'), vacant: unitCount('vacant'), maintenance: unitCount('maintenance') },
      occupancyRate: logic.occupancyRate(unitCount('occupied'), totalUnits),
    },
    rent: {
      monthlyRentRoll: round2(rentRoll.rent), // current monthly rent on active leases
      potentialMonthlyRent: round2(unitRows.reduce((s, r) => s + r.rent, 0)), // listed rent of every unit
      vacantMonthlyRent: round2(unit.vacant ? unit.vacant.rent : 0), // listed rent sitting empty
    },
    receivables: {
      outstanding: round2(receivable.outstanding),
      outstandingInvoices: receivable.count,
      overdue: round2(receivable.overdue_amount),
      overdueInvoices: receivable.overdue_count,
    },
    collections: {
      thisMonth: round2(collected.thisMonth || 0),
      lastMonth: round2(collected.lastMonth || 0),
      // Rent invoices falling due this month, and how much of them has been paid so far.
      rentDueThisMonth: { billed: round2(due.billed), collected: round2(due.collected), rate: logic.percent(due.collected, due.billed) },
    },
    leases: { active: activeLeases, expiringIn30Days: exp30, expiringIn60Days: exp60, expiringIn90Days: exp90 },
    maintenance: { open: mOpen, urgent: mUrgent, unassigned: mUnassigned, inProgress: mInProgress },
  };
}

// ---------- occupancy ----------

async function occupancy(query) {
  const { rows } = await pool.query(
    `SELECT p.id AS "propertyId", p.name AS property, count(*) AS total,
            count(*) FILTER (WHERE u.status = 'occupied') AS occupied,
            count(*) FILTER (WHERE u.status = 'vacant') AS vacant,
            count(*) FILTER (WHERE u.status = 'maintenance') AS maintenance,
            sum(monthly_rent(u.rent_amount, u.rent_period)) AS "potentialRent",
            coalesce(sum(monthly_rent(u.rent_amount, u.rent_period)) FILTER (WHERE u.status = 'vacant'), 0) AS "vacantRent"
     FROM units u JOIN properties p ON p.id = u.property_id
     ${query.property ? 'WHERE u.property_id = $1' : ''}
     GROUP BY p.id, p.name
     ORDER BY lower(p.name), p.name`,
    query.property ? [query.property] : []
  );

  const properties = rows.map((r) => ({
    ...r,
    potentialRent: round2(r.potentialRent),
    vacantRent: round2(r.vacantRent),
    occupancyRate: logic.occupancyRate(r.occupied, r.total),
  }));
  const sum = (key) => properties.reduce((s, r) => s + r[key], 0);
  const totals = {
    total: sum('total'),
    occupied: sum('occupied'),
    vacant: sum('vacant'),
    maintenance: sum('maintenance'),
    potentialRent: round2(sum('potentialRent')),
    vacantRent: round2(sum('vacantRent')),
  };
  totals.occupancyRate = logic.occupancyRate(totals.occupied, totals.total);
  return { properties, totals };
}

// ---------- rent roll ----------
// monthlyRent is the rent per month, so daily and yearly rents can be added up with monthly ones. rentAmount and
// rentPeriod are the rent as it was agreed (for example 24000 per year).

async function rentRoll(query) {
  const { rows: leases } = await pool.query(
    `SELECT l.id, p.name AS property, u.unit_number, t.name AS tenant, l.start_date, l.end_date, l.payment_frequency,
            l.rent_amount, l.rent_period, monthly_rent(l.rent_amount, l.rent_period) AS monthly_rent, l.deposit_amount,
            coalesce((SELECT sum(i.balance) FROM invoices i WHERE i.lease_id = l.id AND i.status = ANY($1)), 0) AS outstanding
     FROM leases l
     JOIN units u ON u.id = l.unit_id
     JOIN properties p ON p.id = u.property_id
     JOIN tenants t ON t.id = l.tenant_id
     WHERE l.status = 'active' ${query.property ? 'AND u.property_id = $2' : ''}`,
    query.property ? [PAYABLE, query.property] : [PAYABLE]
  );

  const rows = leases
    .map((l) => ({
      leaseId: l.id,
      property: l.property,
      unit: l.unit_number,
      tenant: l.tenant,
      startDate: l.start_date,
      endDate: l.end_date,
      paymentFrequency: l.payment_frequency,
      monthlyRent: l.monthly_rent, // the rent per month, whatever it was quoted in
      rentAmount: l.rent_amount,
      rentPeriod: l.rent_period,
      deposit: l.deposit_amount,
      outstanding: round2(l.outstanding),
    }))
    .sort((a, b) => a.property.localeCompare(b.property) || a.unit.localeCompare(b.unit, undefined, { numeric: true }));

  const totals = {
    leases: rows.length,
    monthlyRent: round2(rows.reduce((s, r) => s + r.monthlyRent, 0)),
    deposits: round2(rows.reduce((s, r) => s + r.deposit, 0)),
    outstanding: round2(rows.reduce((s, r) => s + r.outstanding, 0)),
  };
  return { asOf: startOfTodayUtc(), rows, totals };
}

// ---------- income ----------

async function income(query) {
  const today = startOfTodayUtc();
  const { from, to } = resolveRange(query, logic.defaultIncomeFrom(today), today);
  const groupBy = query.groupBy || 'month';
  const sum = (rows, key) => round2(rows.reduce((s, r) => s + r[key], 0));

  if (groupBy === 'month') {
    const [collectedRows, billedRows] = await Promise.all([
      pool
        .query(
          `SELECT to_char(paid_at AT TIME ZONE 'UTC', 'YYYY-MM') AS _id, sum(amount) AS collected, count(*) AS count
           FROM payments WHERE status = 'completed' AND paid_at >= $1 AND paid_at <= $2 GROUP BY 1`,
          [from, to]
        )
        .then((r) => r.rows),
      pool
        .query(
          `SELECT to_char(due_date AT TIME ZONE 'UTC', 'YYYY-MM') AS _id, sum(total) AS billed, sum(amount_paid) AS "billedCollected"
           FROM invoices WHERE status <> 'void' AND due_date >= $1 AND due_date <= $2 GROUP BY 1`,
          [from, to]
        )
        .then((r) => r.rows),
    ]);
    const rows = logic.fillMonthly(logic.monthKeys(from, to), collectedRows, billedRows);
    return {
      from, to, groupBy, rows,
      totals: {
        collected: sum(rows, 'collected'),
        payments: rows.reduce((s, r) => s + r.payments, 0),
        billed: sum(rows, 'billed'),
        billedCollected: sum(rows, 'billedCollected'),
      },
    };
  }

  const sql =
    groupBy === 'property'
      ? `SELECT p.id AS "propertyId", p.name AS property, sum(pm.amount) AS collected, count(*) AS payments
         FROM payments pm
         JOIN invoices i ON i.id = pm.invoice_id
         JOIN units u ON u.id = i.unit_id
         JOIN properties p ON p.id = u.property_id
         WHERE pm.status = 'completed' AND pm.paid_at >= $1 AND pm.paid_at <= $2
         GROUP BY p.id, p.name ORDER BY collected DESC, p.name`
      : `SELECT method, sum(amount) AS collected, count(*) AS payments
         FROM payments WHERE status = 'completed' AND paid_at >= $1 AND paid_at <= $2
         GROUP BY method ORDER BY collected DESC, method`;
  const rows = (await pool.query(sql, [from, to])).rows.map((r) => ({ ...r, collected: round2(r.collected) }));
  return { from, to, groupBy, rows, totals: { collected: sum(rows, 'collected'), payments: rows.reduce((s, r) => s + r.payments, 0) } };
}

// ---------- receivables ageing ----------

async function aging(query) {
  const { rows } = await pool.query(
    `SELECT i.invoice_number, i.due_date, i.balance, t.id AS tenant_id, t.name AS tenant_name, u.unit_number, p.name AS property_name
     FROM invoices i
     JOIN tenants t ON t.id = i.tenant_id
     JOIN units u ON u.id = i.unit_id
     JOIN properties p ON p.id = u.property_id
     WHERE i.status = ANY($1) AND i.balance > 0`,
    [PAYABLE]
  );
  const invoices = rows.map((r) => ({
    invoiceNumber: r.invoice_number,
    dueDate: r.due_date,
    balance: r.balance,
    tenant: { _id: r.tenant_id, name: r.tenant_name },
    unit: { unitNumber: r.unit_number, property: { name: r.property_name } },
  }));
  return logic.buildAging(invoices, startOfTodayUtc(), query.limit || 20);
}

// ---------- maintenance ----------

async function maintenance(query) {
  const today = startOfTodayUtc();
  const { from, to } = resolveRange(query, addDaysUtc(today, -89), today); // last 90 days by default
  // `field` is always one of three fixed column names from this file, never from the request.
  const countBy = (field) =>
    pool
      .query(`SELECT ${field} AS _id, count(*) AS count FROM maintenance_requests WHERE created_at >= $1 AND created_at <= $2 GROUP BY 1`, [from, to])
      .then((r) => r.rows);

  const [createdCount, byStatus, byCategory, byPriority, resolved, openNow, openOver7] = await Promise.all([
    count('SELECT count(*) AS n FROM maintenance_requests WHERE created_at >= $1 AND created_at <= $2', [from, to]),
    countBy('status'),
    countBy('category'),
    countBy('priority'),
    one(
      `SELECT count(*) AS count,
              coalesce(avg(extract(epoch FROM (resolved_at - created_at)) * 1000), 0) AS avg_ms,
              coalesce(sum(actual_cost), 0) AS actual_cost,
              coalesce(sum(charged_amount), 0) AS charged
       FROM maintenance_requests WHERE resolved_at >= $1 AND resolved_at <= $2`,
      [from, to]
    ),
    count('SELECT count(*) AS n FROM maintenance_requests WHERE status = ANY($1)', [ACTIVE_STATUSES]),
    count('SELECT count(*) AS n FROM maintenance_requests WHERE status = ANY($1) AND created_at < $2', [ACTIVE_STATUSES, addDaysUtc(today, -7)]),
  ]);

  return {
    from,
    to,
    created: createdCount,
    byStatus: logic.countMap(byStatus, MAINTENANCE_STATUSES),
    byCategory: logic.countMap(byCategory, MAINTENANCE_CATEGORIES),
    byPriority: logic.countMap(byPriority, MAINTENANCE_PRIORITIES),
    resolved: {
      count: resolved.count,
      avgResolutionDays: resolved.count ? Math.round((resolved.avg_ms / DAY_MS) * 10) / 10 : null,
      actualCost: round2(resolved.actual_cost),
      chargedToTenants: round2(resolved.charged),
    },
    backlog: { openNow, openOlderThan7Days: openOver7 },
  };
}

module.exports = { dashboard, occupancy, rentRoll, income, aging, maintenance };
