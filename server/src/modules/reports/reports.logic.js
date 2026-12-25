// Pure report helpers (no database), unit-tested in test/reports.test.js.
const { DAY_MS } = require('../../utils/dates');
const { round2 } = require('../../utils/money');

const percent = (part, whole) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : null);

// Occupied units as a share of ALL units. Units under maintenance count as not occupied.
const occupancyRate = (occupied, total) => (total > 0 ? Math.round((occupied / total) * 1000) / 10 : 0);

// ---------- receivables ageing ----------
const AGING_BUCKETS = [
  { key: 'current', label: 'Not yet due', min: -Infinity, max: 0 },
  { key: 'd1_30', label: '1-30 days', min: 1, max: 30 },
  { key: 'd31_60', label: '31-60 days', min: 31, max: 60 },
  { key: 'd61_90', label: '61-90 days', min: 61, max: 90 },
  { key: 'd90_plus', label: '90+ days', min: 91, max: Infinity },
];

const daysOverdue = (dueDate, today) => Math.floor((today.getTime() - new Date(dueDate).getTime()) / DAY_MS);

const bucketFor = (days) => AGING_BUCKETS.find((b) => days >= b.min && days <= b.max);

// invoices: [{ invoiceNumber, tenant: {_id, name}, unit: {unitNumber, property: {name}}, dueDate, balance }]
function buildAging(invoices, today, tenantLimit = 20) {
  const buckets = AGING_BUCKETS.map((b) => ({ key: b.key, label: b.label, count: 0, amount: 0 }));
  const tenants = new Map();
  const rows = [];
  let total = 0;

  for (const inv of invoices) {
    const days = daysOverdue(inv.dueDate, today);
    const def = bucketFor(days);
    const bucket = buckets.find((b) => b.key === def.key);
    bucket.count += 1;
    bucket.amount = round2(bucket.amount + inv.balance);
    total = round2(total + inv.balance);

    const t = inv.tenant || {};
    const tid = String(t._id || 'unknown');
    const entry = tenants.get(tid) || { tenantId: tid, name: t.name || 'Unknown', total: 0, invoices: 0, oldestDaysOverdue: 0 };
    entry.total = round2(entry.total + inv.balance);
    entry.invoices += 1;
    entry.oldestDaysOverdue = Math.max(entry.oldestDaysOverdue, days);
    tenants.set(tid, entry);

    rows.push({
      invoiceNumber: inv.invoiceNumber,
      tenant: t.name || 'Unknown',
      property: inv.unit && inv.unit.property ? inv.unit.property.name : '',
      unit: inv.unit ? inv.unit.unitNumber : '',
      dueDate: inv.dueDate,
      daysOverdue: Math.max(days, 0),
      bucket: def.label,
      balance: inv.balance,
    });
  }

  const overdueTotal = round2(buckets.filter((b) => b.key !== 'current').reduce((s, b) => s + b.amount, 0));
  rows.sort((a, b) => b.daysOverdue - a.daysOverdue || b.balance - a.balance);

  return {
    asOf: today,
    total,
    overdueTotal,
    count: invoices.length,
    buckets,
    tenants: [...tenants.values()].sort((a, b) => b.total - a.total).slice(0, tenantLimit),
    rows,
  };
}

// ---------- monthly series ----------
// Every "YYYY-MM" from the month of `from` to the month of `to`, inclusive.
function monthKeys(from, to) {
  const keys = [];
  let y = from.getUTCFullYear();
  let m = from.getUTCMonth();
  const endY = to.getUTCFullYear();
  const endM = to.getUTCMonth();
  while (y < endY || (y === endY && m <= endM)) {
    keys.push(`${y}-${String(m + 1).padStart(2, '0')}`);
    m += 1;
    if (m > 11) {
      m = 0;
      y += 1;
    }
  }
  return keys;
}

// First day of the month, 11 months before today's month: a 12-month window by default.
const defaultIncomeFrom = (today) => new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 11, 1));

// collectedRows: [{ _id:'2026-01', collected, count }]   billedRows: [{ _id:'2026-01', billed, billedCollected }]
// Months with no activity are returned as zeros so charts have no gaps.
function fillMonthly(keys, collectedRows, billedRows) {
  const collected = new Map(collectedRows.map((r) => [r._id, r]));
  const billed = new Map(billedRows.map((r) => [r._id, r]));
  return keys.map((month) => {
    const c = collected.get(month) || { collected: 0, count: 0 };
    const b = billed.get(month) || { billed: 0, billedCollected: 0 };
    return {
      month,
      collected: round2(c.collected),
      payments: c.count,
      billed: round2(b.billed),
      billedCollected: round2(b.billedCollected),
      collectionRate: percent(b.billedCollected, b.billed),
    };
  });
}

// [{_id:'open', count:2}] + ['open','closed'] -> { open: 2, closed: 0 }
function countMap(rows, keys) {
  const map = Object.fromEntries(keys.map((k) => [k, 0]));
  for (const r of rows) map[r._id] = r.count;
  return map;
}

// ---------- CSV ----------
function csvCell(value) {
  if (value === null || value === undefined) return '';
  let s = String(value);
  // Stop spreadsheet apps from running text that starts like a formula (=, +, -, @).
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  if (/[",\n\r]/.test(s)) s = `"${s.replace(/"/g, '""')}"`;
  return s;
}

// columns: [{ label, value: (row) => any }]
function toCsv(columns, rows) {
  const header = columns.map((c) => csvCell(c.label)).join(',');
  const lines = rows.map((r) => columns.map((c) => csvCell(c.value(r))).join(','));
  return `\uFEFF${[header, ...lines].join('\r\n')}\r\n`; // BOM so Excel reads UTF-8 names correctly
}

module.exports = {
  percent,
  occupancyRate,
  AGING_BUCKETS,
  daysOverdue,
  bucketFor,
  buildAging,
  monthKeys,
  defaultIncomeFrom,
  fillMonthly,
  countMap,
  csvCell,
  toCsv,
};
