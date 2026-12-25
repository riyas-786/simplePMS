const { pool, tx, filter, insert, update: updateRow } = require('../../db');
const ApiError = require('../../utils/ApiError');
const { ACTIVE_STATUSES } = require('../maintenance/maintenance.rules');
const { parsePagination, buildMeta, likePattern } = require('../../utils/pagination');
const store = require('./users.store');

async function list(query) {
  const pg = parsePagination(query);
  const f = filter();
  if (query.role) f.add('role = ?', query.role);
  if (query.isActive) f.add('is_active = ?', query.isActive === 'true');
  if (query.search) {
    const like = likePattern(query.search);
    f.add('(name ILIKE ? OR email ILIKE ?)', like, like);
  }
  const total = (await pool.query(`SELECT count(*) AS n FROM users ${f.where()}`, f.params)).rows[0].n;
  const rows = (
    await pool.query(
      `SELECT * FROM users ${f.where()} ORDER BY created_at DESC, id LIMIT $${f.params.length + 1} OFFSET $${f.params.length + 2}`,
      [...f.params, pg.limit, pg.skip]
    )
  ).rows;
  return { data: rows.map(store.toUser), meta: buildMeta(pg, total) };
}

async function getById(id) {
  const user = await store.findById(id);
  if (!user) throw ApiError.notFound('User not found');
  return user;
}

async function create(data) {
  const email = data.email.toLowerCase().trim();
  if (await store.findRowByEmail(email)) throw ApiError.conflict('A user with this email already exists');
  const row = await insert('users', {
    name: data.name,
    email,
    phone: data.phone,
    role: data.role,
    password_hash: await store.hashPassword(data.password),
  });
  return store.toUser(row);
}

async function update(id, data, actingUser) {
  const user = await getById(id);

  if (id === actingUser.id && (data.role !== undefined || data.isActive === false)) {
    throw ApiError.badRequest('You cannot change your own role or deactivate yourself');
  }

  const leavingMaintenance =
    user.role === 'maintenance' && ((data.role && data.role !== 'maintenance') || data.isActive === false);
  if (leavingMaintenance) {
    const open = await pool.query(
      'SELECT 1 FROM maintenance_requests WHERE assigned_to = $1 AND status = ANY($2) LIMIT 1',
      [id, ACTIVE_STATUSES]
    );
    if (open.rowCount) throw ApiError.conflict('This user still has open maintenance requests assigned. Reassign them first.');
  }

  const cols = { name: data.name, phone: data.phone, role: data.role, is_active: data.isActive };
  if (data.password) cols.password_hash = await store.hashPassword(data.password);

  const row = await tx(async (client) => {
    const saved = await updateRow('users', id, cols, client);
    if (data.password || data.isActive === false) await client.query('DELETE FROM refresh_tokens WHERE user_id = $1', [id]);
    return saved;
  });
  return store.toUser(row);
}

async function deactivate(id, actingUser) {
  return update(id, { isActive: false }, actingUser);
}

module.exports = { list, getById, create, update, deactivate };
