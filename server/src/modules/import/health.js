// "Check my data": things in the database that look wrong, in plain words. Reads only.
const { pool } = require('../../db');
const { startOfTodayUtc } = require('../../utils/dates');

const q = async (sql) => (await pool.query(sql)).rows;

async function check() {
  const today = startOfTodayUtc();
  const issues = [];
  const add = (level, title, count, hint) => count > 0 && issues.push({ level, title, count, hint });

  const [units, activeLeases, tenants] = await Promise.all([
    q('SELECT id, status, rent_amount, rent_period FROM units'),
    q("SELECT unit_id, end_date, rent_amount, rent_period FROM leases WHERE status = 'active'"),
    q('SELECT email FROM tenants WHERE is_active'),
  ]);
  const unitById = new Map(units.map((u) => [u.id, u]));
  const leasedUnits = new Set(activeLeases.map((l) => l.unit_id));

  add('error', 'Active leases whose unit is not marked occupied', activeLeases.filter((l) => unitById.get(l.unit_id)?.status !== 'occupied').length, 'Open the unit and set it to occupied, or end the lease.');
  add('error', 'Units marked occupied that have no active lease', units.filter((u) => u.status === 'occupied' && !leasedUnits.has(u.id)).length, 'Add the lease, or set the unit to vacant.');
  add('warning', 'Active leases whose end date has passed', activeLeases.filter((l) => l.end_date < today).length, 'Renew or end them. The nightly check also expires them.');
  add('warning', 'Units with a rent of 0', units.filter((u) => !(u.rent_amount > 0)).length, 'Open the unit and enter its rent.');
  add('warning', 'Tenants with no email address', tenants.filter((t) => !t.email).length, 'They cannot receive email reminders. Add their email on the tenant record.');
  add('warning', 'Active leases whose rent differs from the unit rent', activeLeases.filter((l) => unitById.get(l.unit_id) && (l.rent_amount !== unitById.get(l.unit_id).rent_amount || l.rent_period !== unitById.get(l.unit_id).rent_period)).length, 'Often fine (a negotiated rent). Check if unexpected.');
  const overdue = (await pool.query("SELECT count(*) AS n FROM invoices WHERE status IN ('open', 'partially_paid') AND due_date < $1", [today])).rows[0].n;
  add('info', 'Overdue invoices waiting for payment', overdue, 'See the Invoices screen, filter Overdue.');

  const counts = { units: units.length, tenants: tenants.length, activeLeases: activeLeases.length };
  return { counts, issues, ok: !issues.some((i) => i.level !== 'info') };
}

module.exports = { check };
