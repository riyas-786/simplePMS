const { pool, filter, insert, update: updateRow, camel } = require('../../db');
const ApiError = require('../../utils/ApiError');
const { parsePagination, buildMeta, likePattern } = require('../../utils/pagination');
const { addressOf } = require('../properties/property.mapper');

// A unit as the website sees it. `property` can be a ready object; otherwise it is just the id.
function shapeUnit(row, property) {
  const { property_name: _n, property_city: _c, ...rest } = row;
  const out = camel(rest);
  out.property = property || out.propertyId;
  delete out.propertyId;
  return out;
}

// Unit "2" sorts before unit "10", and "A2" before "A10".
const NATURAL_UNIT_ORDER = `
  regexp_replace(u.unit_number, '\\d.*$', ''),
  COALESCE(substring(u.unit_number from '\\d+')::numeric, -1),
  u.unit_number`;

async function list(query) {
  const pg = parsePagination(query);
  const f = filter();
  if (query.property) f.add('u.property_id = ?', query.property);
  if (query.status) f.add('u.status = ?', query.status);
  if (query.bedrooms !== undefined) f.add('u.bedrooms = ?', query.bedrooms);
  // rent limits compare the rent per month, whatever the unit is quoted in
  if (query.minRent !== undefined) f.add('monthly_rent(u.rent_amount, u.rent_period) >= ?', query.minRent);
  if (query.maxRent !== undefined) f.add('monthly_rent(u.rent_amount, u.rent_period) <= ?', query.maxRent);
  if (query.search) f.add('u.unit_number ILIKE ?', likePattern(query.search));

  const total = (await pool.query(`SELECT count(*) AS n FROM units u ${f.where()}`, f.params)).rows[0].n;
  const rows = (
    await pool.query(
      `SELECT u.*, p.name AS property_name, p.city AS property_city
       FROM units u JOIN properties p ON p.id = u.property_id
       ${f.where()}
       ORDER BY p.created_at, u.property_id, ${NATURAL_UNIT_ORDER}
       LIMIT $${f.params.length + 1} OFFSET $${f.params.length + 2}`,
      [...f.params, pg.limit, pg.skip]
    )
  ).rows;

  const data = rows.map((r) => shapeUnit(r, { id: r.property_id, name: r.property_name, address: { city: r.property_city } }));
  return { data, meta: buildMeta(pg, total) };
}

async function getById(id) {
  const row = (
    await pool.query(
      `SELECT u.*, p.name AS property_name, p.address_line1, p.address_line2, p.city, p.state, p.country, p.postal_code
       FROM units u JOIN properties p ON p.id = u.property_id WHERE u.id = $1`,
      [id]
    )
  ).rows[0];
  if (!row) throw ApiError.notFound('Unit not found');

  const lease = (
    await pool.query(
      `SELECT l.id, l.start_date, l.end_date, l.rent_amount, t.id AS tenant_id, t.name AS tenant_name, t.phone AS tenant_phone
       FROM leases l JOIN tenants t ON t.id = l.tenant_id
       WHERE l.unit_id = $1 AND l.status = 'active' LIMIT 1`,
      [id]
    )
  ).rows[0];
  const activeLease = lease
    ? {
        id: lease.id,
        tenant: { id: lease.tenant_id, name: lease.tenant_name, phone: lease.tenant_phone },
        startDate: lease.start_date,
        endDate: lease.end_date,
        rentAmount: lease.rent_amount,
      }
    : null;

  const unitColumns = Object.fromEntries(Object.entries(row).filter(([k]) => !/^(address_line1|address_line2|city|state|country|postal_code)$/.test(k)));
  return {
    ...shapeUnit(unitColumns, { id: row.property_id, name: row.property_name, address: addressOf(row) }),
    activeLease,
  };
}

async function create(data) {
  if (data.status === 'occupied') {
    throw ApiError.badRequest('A unit becomes occupied by activating a lease');
  }
  if (!(await pool.query('SELECT 1 FROM properties WHERE id = $1', [data.property])).rowCount) {
    throw ApiError.badRequest('Property does not exist');
  }
  const row = await insert('units', {
    property_id: data.property,
    unit_number: data.unitNumber,
    floor: data.floor,
    bedrooms: data.bedrooms,
    bathrooms: data.bathrooms,
    area_sqft: data.areaSqft,
    rent_amount: data.rentAmount,
    rent_period: data.rentPeriod,
    deposit_amount: data.depositAmount,
    status: data.status,
    amenities: data.amenities,
    notes: data.notes,
  });
  return shapeUnit(row);
}

async function update(id, data) {
  // "occupied" is owned by the lease workflow; managers can only toggle vacant/maintenance.
  if (data.status !== undefined) {
    const hasActiveLease = (await pool.query("SELECT 1 FROM leases WHERE unit_id = $1 AND status = 'active' LIMIT 1", [id])).rowCount > 0;
    if (hasActiveLease && data.status !== 'occupied') {
      throw ApiError.conflict('Unit has an active lease. Terminate it before changing the unit status.');
    }
    if (!hasActiveLease && data.status === 'occupied') {
      throw ApiError.badRequest('A unit becomes occupied by activating a lease');
    }
  }
  const row = await updateRow('units', id, {
    unit_number: data.unitNumber,
    floor: data.floor,
    bedrooms: data.bedrooms,
    bathrooms: data.bathrooms,
    area_sqft: data.areaSqft,
    rent_amount: data.rentAmount,
    rent_period: data.rentPeriod,
    deposit_amount: data.depositAmount,
    status: data.status,
    amenities: data.amenities,
    notes: data.notes,
  });
  if (!row) throw ApiError.notFound('Unit not found');
  return shapeUnit(row);
}

async function remove(id) {
  if ((await pool.query('SELECT 1 FROM leases WHERE unit_id = $1 LIMIT 1', [id])).rowCount) {
    throw ApiError.conflict('Unit has lease history and cannot be deleted.');
  }
  if ((await pool.query('SELECT 1 FROM maintenance_requests WHERE unit_id = $1 LIMIT 1', [id])).rowCount) {
    throw ApiError.conflict('Unit has maintenance history and cannot be deleted.');
  }
  const { rowCount } = await pool.query('DELETE FROM units WHERE id = $1', [id]);
  if (!rowCount) throw ApiError.notFound('Unit not found');
}

module.exports = { list, getById, create, update, remove };
