const { pool, tx, insert } = require('../../db');
const ApiError = require('../../utils/ApiError');
const { toRecords } = require('../../utils/csv');
const { startOfTodayUtc, addDaysUtc } = require('../../utils/dates');
const { buildPeriod } = require('../invoices/billing');
const core = require('./import-core');

const lower = (s) => String(s || '').trim().toLowerCase();
const digits = (s) => String(s || '').replace(/\D/g, '');

// The first billing period that starts after today: an imported, already-running lease is billed from there on,
// because the current period was invoiced and paid before simplePMS was used.
function billFromFor(lease, today) {
  for (let i = 0; i < 600; i += 1) {
    const p = buildPeriod(lease, i);
    if (p.periodStart > lease.endDate) break;
    if (p.periodStart > today) return p.periodStart;
  }
  return addDaysUtc(lease.endDate, 1);
}

// Reads and checks the file against what is already in the database. Changes nothing.
async function analyse(kind, text, { today = startOfTodayUtc() } = {}) {
  if (!core.KINDS.includes(kind)) throw ApiError.notFound('Unknown kind of import');
  let parsed;
  try {
    parsed = toRecords(text);
  } catch (err) {
    throw ApiError.badRequest(err.message);
  }
  if (parsed.headers.length === 0 || parsed.records.length === 0) throw ApiError.badRequest('The file has no rows. The first row must be the column names, followed by your data.');
  if (parsed.records.length > core.MAX_ROWS) throw ApiError.badRequest(`The file has ${parsed.records.length} rows; the limit is ${core.MAX_ROWS} at a time. Split it into smaller files.`);

  const headerInfo = core.checkHeaders(kind, parsed.headers);
  if (headerInfo.missing.length) {
    throw ApiError.badRequest(`The file has no column for: ${headerInfo.missing.join(', ')}. Download the template to see the column names.`);
  }

  const rows = [];
  const seen = new Map();
  for (const rec of parsed.records) {
    const values = {};
    for (const [h, key] of Object.entries(headerInfo.keyByHeader)) values[key] = rec.values[h];
    const read = core.readRow(kind, values, { today });
    const entry = { row: rec.row, data: read.data, key: read.key, errors: [...read.errors], skip: null };
    if (rec.extraCells) entry.errors.push('This row has more cells than the header row. A comma inside a value may need quotes');
    if (kind !== 'leases') {
      if (seen.has(read.key)) entry.errors.push(`Same as row ${seen.get(read.key)} in this file`);
      else seen.set(read.key, rec.row);
    }
    rows.push(entry);
  }

  await RESOLVERS[kind](rows, { today });

  const errors = [];
  const skipped = [];
  let create = 0;
  for (const r of rows) {
    if (r.errors.length) r.errors.forEach((message) => errors.push({ row: r.row, message }));
    else if (r.skip) skipped.push({ row: r.row, message: r.skip });
    else create += 1;
  }
  return {
    kind,
    total: rows.length,
    willCreate: create,
    skipped,
    errors,
    ignoredColumns: headerInfo.ignored,
    notes: kind === 'leases' || kind === 'tenants' ? ['Dates written with slashes are read day first: 03/04/2026 is 3 April 2026.'] : [],
    rows,
  };
}

const q = async (sql, params = []) => (await pool.query(sql, params)).rows;

const RESOLVERS = {
  async properties(rows) {
    const existing = new Set((await q('SELECT name FROM properties')).map((p) => lower(p.name)));
    for (const r of rows) if (!r.errors.length && existing.has(r.key)) r.skip = 'A property with this name already exists';
  },

  async units(rows) {
    const props = new Map((await q('SELECT id, name FROM properties')).map((p) => [lower(p.name), p]));
    const have = new Set((await q('SELECT property_id, unit_number FROM units')).map((u) => `${u.property_id}|${lower(u.unit_number)}`));
    for (const r of rows) {
      if (r.errors.length) continue;
      const prop = props.get(lower(r.data.propertyName));
      if (!prop) {
        r.errors.push(`Property "${r.data.propertyName}" is not in simplePMS. Import the properties first, and check the spelling`);
        continue;
      }
      r.data.property = prop.id;
      if (have.has(`${prop.id}|${lower(r.data.unitNumber)}`)) r.skip = 'This unit already exists in that property';
    }
  },

  async tenants(rows) {
    const all = await q('SELECT name, email, phone FROM tenants');
    const emails = new Set(all.filter((t) => t.email).map((t) => lower(t.email)));
    const namePhone = new Set(all.map((t) => `${lower(t.name)}|${digits(t.phone)}`));
    for (const r of rows) {
      if (r.errors.length) continue;
      if (r.data.email && emails.has(r.data.email)) r.skip = 'A tenant with this email already exists';
      else if (namePhone.has(`${lower(r.data.name)}|${digits(r.data.phone)}`)) r.skip = 'A tenant with this name and phone already exists';
    }
  },

  async leases(rows, { today }) {
    const props = new Map((await q('SELECT id, name FROM properties')).map((p) => [lower(p.name), p]));
    const units = await q('SELECT id, property_id, unit_number, rent_amount, rent_period, deposit_amount, status FROM units');
    const unitByKey = new Map(units.map((u) => [`${u.property_id}|${lower(u.unit_number)}`, u]));
    const tenants = await q('SELECT id, name, email, phone FROM tenants WHERE is_active');
    const byEmail = new Map(tenants.filter((t) => t.email).map((t) => [lower(t.email), t]));
    const byPhone = new Map();
    for (const t of tenants) {
      const d = digits(t.phone);
      byPhone.set(d, [...(byPhone.get(d) || []), t]);
    }
    const existingLeases = await q("SELECT unit_id, start_date, end_date, status FROM leases WHERE status IN ('draft', 'active')");
    const planned = new Map(); // unit id -> ranges of rows from this file

    for (const r of rows) {
      if (r.errors.length) continue;
      const d = r.data;
      const prop = props.get(lower(d.propertyName));
      if (!prop) {
        r.errors.push(`Property "${d.propertyName}" is not in simplePMS`);
        continue;
      }
      const unit = unitByKey.get(`${prop.id}|${lower(d.unitNumber)}`);
      if (!unit) {
        r.errors.push(`Unit "${d.unitNumber}" is not in ${prop.name}. Import the units first`);
        continue;
      }
      const ref = lower(d.tenantRef);
      let tenant = byEmail.get(ref);
      if (!tenant) {
        const found = byPhone.get(digits(d.tenantRef)) || [];
        if (found.length > 1) {
          r.errors.push(`More than one tenant has the phone ${d.tenantRef}. Use the tenant's email instead`);
          continue;
        }
        tenant = found[0];
      }
      if (!tenant) {
        r.errors.push(`No tenant has the email or phone "${d.tenantRef}". Import the tenants first, and check the spelling`);
        continue;
      }
      d.unit = unit.id;
      d.tenant = tenant.id;
      // A rent left blank is the unit's rent, in whatever the unit is quoted in; a typed rent with no period is monthly.
      if (d.rentAmount === undefined) {
        d.rentAmount = unit.rent_amount;
        d.rentPeriod ??= unit.rent_period;
      } else {
        d.rentPeriod ??= 'monthly';
      }
      d.depositAmount ??= unit.deposit_amount;

      const clash = existingLeases.find((l) => l.unit_id === unit.id && core.overlaps(l.start_date, l.end_date, d.startDate, d.endDate));
      if (clash) {
        // The same lease imported twice is not an error: it is simply already there.
        r.skip = clash.start_date.getTime() === d.startDate.getTime() && clash.end_date.getTime() === d.endDate.getTime() ? 'This lease already exists' : null;
        if (!r.skip) r.errors.push(`Overlaps an existing ${clash.status} lease on this unit (${clash.start_date.toISOString().slice(0, 10)} to ${clash.end_date.toISOString().slice(0, 10)})`);
        continue;
      }
      const mine = planned.get(unit.id) || [];
      const dup = mine.find((m) => core.overlaps(m.startDate, m.endDate, d.startDate, d.endDate));
      if (dup) {
        r.errors.push(`Overlaps row ${dup.row} for the same unit`);
        continue;
      }
      if (d.status === 'active' && unit.status !== 'vacant') {
        r.errors.push(`Unit ${d.unitNumber} is marked ${unit.status}, not vacant, so a lease cannot be made active. Fix the unit first`);
        continue;
      }
      if (d.status === 'active' && mine.some((m) => m.status === 'active')) {
        r.errors.push('This unit already has another active lease in this file');
        continue;
      }
      mine.push({ row: r.row, startDate: d.startDate, endDate: d.endDate, status: d.status });
      planned.set(unit.id, mine);
    }
  },
};

// Does the import. Only runs when the check found no errors. It is all or nothing: if the database refuses
// anything, nothing at all is saved.
async function run(kind, text, user) {
  const report = await analyse(kind, text);
  if (report.errors.length) throw ApiError.badRequest(`The file has ${report.errors.length} problem${report.errors.length === 1 ? '' : 's'}. Nothing was imported. Fix them and check again.`);
  const today = startOfTodayUtc();
  let created = 0;
  try {
    await tx(async (client) => {
      for (const r of report.rows) {
        if (r.skip) continue;
        const d = r.data;
        if (kind === 'properties') {
          await insert('properties', {
            name: d.name, type: d.type,
            address_line1: d.address.line1, address_line2: d.address.line2, city: d.address.city,
            state: d.address.state, country: d.address.country, postal_code: d.address.postalCode,
          }, client);
        } else if (kind === 'units') {
          await insert('units', {
            property_id: d.property, unit_number: d.unitNumber, rent_amount: d.rentAmount, rent_period: d.rentPeriod, deposit_amount: d.depositAmount,
            bedrooms: d.bedrooms, bathrooms: d.bathrooms, floor: d.floor, area_sqft: d.areaSqft, notes: d.notes, status: 'vacant',
          }, client);
        } else if (kind === 'tenants') {
          await insert('tenants', {
            name: d.name, email: d.email, phone: d.phone, id_type: d.idType, id_number: d.idNumber,
            nationality: d.nationality, date_of_birth: d.dateOfBirth, notes: d.notes,
          }, client);
        } else {
          const active = d.status === 'active';
          await insert('leases', {
            unit_id: d.unit, tenant_id: d.tenant, start_date: d.startDate, end_date: d.endDate,
            rent_amount: d.rentAmount, rent_period: d.rentPeriod, deposit_amount: d.depositAmount, payment_frequency: d.paymentFrequency, due_day: d.dueDay,
            status: d.status, activated_at: active ? new Date() : d.startDate, deposit_settled: true, notes: d.notes, created_by: user.id,
            bill_from: active ? billFromFor({ startDate: d.startDate, endDate: d.endDate, paymentFrequency: d.paymentFrequency, dueDay: d.dueDay, rentPeriod: d.rentPeriod }, today) : undefined,
          }, client);
          if (active) await client.query("UPDATE units SET status = 'occupied' WHERE id = $1 AND status = 'vacant'", [d.unit]);
        }
        created += 1;
      }
    });
  } catch (err) {
    throw ApiError.conflict(`The import was cancelled and nothing was saved (it stopped at row ${created + 1} of ${report.willCreate}): ${err.detail || err.message}. Fix the file and import again.`);
  }
  return { kind, created, skipped: report.skipped.length };
}

const strip = ({ rows, ...rest }) => ({ ...rest, preview: rows.slice(0, 5).map((r) => ({ row: r.row, ...summaryOf(r.data) })) });
const summaryOf = (d) => Object.fromEntries(Object.entries(d || {}).filter(([, v]) => typeof v === 'string' || typeof v === 'number').slice(0, 6));

const templateFor = (kind) => {
  if (!core.KINDS.includes(kind)) throw ApiError.notFound('Unknown kind of import');
  return core.template(kind);
};

module.exports = { analyse, run, strip, templateFor, billFromFor };
