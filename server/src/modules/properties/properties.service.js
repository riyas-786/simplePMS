const { pool, filter, insert, update: updateRow } = require('../../db');
const ApiError = require('../../utils/ApiError');
const { parsePagination, buildMeta, likePattern } = require('../../utils/pagination');
const { shapeProperty } = require('./property.mapper');

const emptyStats = () => ({ total: 0, vacant: 0, occupied: 0, maintenance: 0 });

async function assertValidManager(managerId) {
  if (!managerId) return;
  const { rows } = await pool.query('SELECT role FROM users WHERE id = $1', [managerId]);
  if (!rows[0] || !['admin', 'manager'].includes(rows[0].role)) {
    throw ApiError.badRequest('manager must be an existing admin or manager user');
  }
}

// Units per status for each of the given properties: { propertyId: { total, vacant, occupied, maintenance } }
async function unitStatsFor(propertyIds) {
  const stats = new Map();
  if (!propertyIds.length) return stats;
  const { rows } = await pool.query(
    'SELECT property_id, status, count(*) AS n FROM units WHERE property_id = ANY($1) GROUP BY property_id, status',
    [propertyIds]
  );
  for (const r of rows) {
    const entry = stats.get(r.property_id) || emptyStats();
    entry[r.status] = r.n;
    entry.total += r.n;
    stats.set(r.property_id, entry);
  }
  return stats;
}

const withManager = (row) =>
  row.manager_id ? { id: row.manager_id, name: row.manager_name, email: row.manager_email } : undefined;

const SELECT_WITH_MANAGER = `
  SELECT p.*, m.name AS manager_name, m.email AS manager_email
  FROM properties p LEFT JOIN users m ON m.id = p.manager_id`;

async function list(query) {
  const pg = parsePagination(query);
  const f = filter();
  if (query.type) f.add('p.type = ?', query.type);
  if (query.isActive) f.add('p.is_active = ?', query.isActive === 'true');
  if (query.search) {
    const like = likePattern(query.search);
    f.add('(p.name ILIKE ? OR p.city ILIKE ? OR p.address_line1 ILIKE ?)', like, like, like);
  }
  const total = (await pool.query(`SELECT count(*) AS n FROM properties p ${f.where()}`, f.params)).rows[0].n;
  const rows = (
    await pool.query(
      `${SELECT_WITH_MANAGER} ${f.where()} ORDER BY p.created_at DESC, p.id LIMIT $${f.params.length + 1} OFFSET $${f.params.length + 2}`,
      [...f.params, pg.limit, pg.skip]
    )
  ).rows;

  const stats = await unitStatsFor(rows.map((r) => r.id));
  const data = rows.map((r) => shapeProperty(r, { manager: withManager(r), unitStats: stats.get(r.id) || emptyStats() }));
  return { data, meta: buildMeta(pg, total) };
}

async function getById(id) {
  const row = (await pool.query(`${SELECT_WITH_MANAGER} WHERE p.id = $1`, [id])).rows[0];
  if (!row) throw ApiError.notFound('Property not found');
  const stats = await unitStatsFor([id]);
  return shapeProperty(row, { manager: withManager(row), unitStats: stats.get(id) || emptyStats() });
}

// The address is always saved as a whole: anything left out is cleared.
function addressColumns(address) {
  return {
    address_line1: address.line1,
    address_line2: address.line2 ?? null,
    city: address.city,
    state: address.state ?? null,
    country: address.country,
    postal_code: address.postalCode ?? null,
  };
}

async function create(data) {
  await assertValidManager(data.manager);
  const row = await insert('properties', {
    name: data.name,
    type: data.type,
    ...addressColumns(data.address),
    description: data.description,
    amenities: data.amenities,
    photos: data.photos,
    manager_id: data.manager,
  });
  return shapeProperty(row);
}

async function update(id, data) {
  await assertValidManager(data.manager);
  const row = await updateRow('properties', id, {
    name: data.name,
    type: data.type,
    ...(data.address ? addressColumns(data.address) : {}),
    description: data.description,
    amenities: data.amenities,
    photos: data.photos,
    manager_id: data.manager, // null removes the manager
    is_active: data.isActive,
  });
  if (!row) throw ApiError.notFound('Property not found');
  return shapeProperty(row);
}

async function remove(id) {
  if ((await pool.query('SELECT 1 FROM maintenance_requests WHERE property_id = $1 LIMIT 1', [id])).rowCount) {
    throw ApiError.conflict('Property has maintenance history and cannot be deleted. Deactivate it instead.');
  }
  if ((await pool.query('SELECT 1 FROM units WHERE property_id = $1 LIMIT 1', [id])).rowCount) {
    throw ApiError.conflict('Cannot delete a property that still has units. Deactivate it instead.');
  }
  const { rowCount } = await pool.query('DELETE FROM properties WHERE id = $1', [id]);
  if (!rowCount) throw ApiError.notFound('Property not found');
}

module.exports = { list, getById, create, update, remove };
