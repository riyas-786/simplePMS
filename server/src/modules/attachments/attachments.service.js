const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { pool, camel } = require('../../db');
const ApiError = require('../../utils/ApiError');
const { sniff, safeName } = require('../../utils/fileType');
const access = require('./attachments.access');
const { storedPath } = require('./attachments.cleanup');

const MAX_PER_OWNER = 20;

// What the access rules need to know about the thing the file is attached to. null = it does not exist.
async function factsFor(ownerType, ownerId) {
  const userOf = async (tenantId) => {
    if (!tenantId) return null;
    const row = (await pool.query('SELECT user_id FROM tenants WHERE id = $1', [tenantId])).rows[0];
    return row && row.user_id ? row.user_id : null;
  };
  if (ownerType === 'maintenance') {
    const r = (await pool.query('SELECT tenant_id, assigned_to, status FROM maintenance_requests WHERE id = $1', [ownerId])).rows[0];
    if (!r) return null;
    return { status: r.status, assignedToId: r.assigned_to, tenantUserId: await userOf(r.tenant_id) };
  }
  if (ownerType === 'lease') {
    const l = (await pool.query('SELECT tenant_id FROM leases WHERE id = $1', [ownerId])).rows[0];
    if (!l) return null;
    return { tenantUserId: await userOf(l.tenant_id) };
  }
  if (ownerType === 'tenant') {
    return (await pool.query('SELECT 1 FROM tenants WHERE id = $1', [ownerId])).rowCount ? {} : null;
  }
  return null;
}

// A person who may not see the owner gets "not found", so they cannot tell whether it exists.
async function visibleFacts(user, ownerType, ownerId) {
  const facts = await factsFor(ownerType, ownerId);
  if (!facts || !access.canView(user, ownerType, facts)) throw ApiError.notFound('Not found');
  return facts;
}

const filePath = (ownerType, storedName) => {
  const full = storedPath(ownerType, storedName);
  if (!full) throw ApiError.notFound('Not found'); // never leave the folder
  return full;
};

// An attachment as the website sees it (never the file's name on disk).
function present(row, user, ownerType, facts) {
  const { stored_name: _stored, uploader_name: uploaderName, ...rest } = row;
  const out = camel(rest);
  out.owner = out.ownerId;
  delete out.ownerId;
  out.uploadedBy = uploaderName ? { id: row.uploaded_by, name: uploaderName } : row.uploaded_by;
  out.canDelete = access.canDelete(user, ownerType, facts, { uploadedBy: row.uploaded_by });
  return out;
}

const SELECT = `
  SELECT a.*, u.name AS uploader_name
  FROM attachments a LEFT JOIN users u ON u.id = a.uploaded_by`;

async function list(user, ownerType, ownerId) {
  const facts = await visibleFacts(user, ownerType, ownerId);
  const { rows } = await pool.query(`${SELECT} WHERE a.owner_type = $1 AND a.owner_id = $2 ORDER BY a.created_at DESC, a.id`, [ownerType, ownerId]);
  return {
    data: rows.map((r) => present(r, user, ownerType, facts)),
    canUpload: access.canUpload(user, ownerType, facts),
    maxPerOwner: MAX_PER_OWNER,
  };
}

async function upload(user, ownerType, ownerId, claimedName, buffer) {
  const facts = await visibleFacts(user, ownerType, ownerId);
  if (!access.canUpload(user, ownerType, facts)) throw ApiError.forbidden('You cannot add files here');
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) throw ApiError.badRequest('No file was received');

  const kind = sniff(buffer);
  if (!kind) throw ApiError.badRequest('Only JPG, PNG and WebP pictures and PDF files can be uploaded');

  const count = (await pool.query('SELECT count(*) AS n FROM attachments WHERE owner_type = $1 AND owner_id = $2', [ownerType, ownerId])).rows[0].n;
  if (count >= MAX_PER_OWNER) throw ApiError.conflict(`Up to ${MAX_PER_OWNER} files can be attached here. Remove one first.`);

  const storedName = `${crypto.randomBytes(16).toString('hex')}.${kind.ext}`;
  const target = filePath(ownerType, storedName);
  await fs.promises.mkdir(path.dirname(target), { recursive: true });
  await fs.promises.writeFile(target, buffer, { flag: 'wx' });

  let id;
  try {
    const { rows } = await pool.query(
      `INSERT INTO attachments (owner_type, owner_id, original_name, stored_name, mime_type, size, uploaded_by, uploaded_by_role)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
      [ownerType, ownerId, safeName(claimedName, kind.ext), storedName, kind.mime, buffer.length, user.id, user.role]
    );
    id = rows[0].id;
  } catch (err) {
    await fs.promises.unlink(target).catch(() => {}); // no record, so no orphan file
    throw err;
  }
  const row = (await pool.query(`${SELECT} WHERE a.id = $1`, [id])).rows[0];
  return present(row, user, ownerType, facts);
}

const findRow = async (id) => (await pool.query('SELECT * FROM attachments WHERE id = $1', [id])).rows[0] || null;

// For downloading: checks the right to see it, and says where the file is.
async function file(user, id) {
  const row = await findRow(id);
  if (!row) throw ApiError.notFound('Not found');
  await visibleFacts(user, row.owner_type, row.owner_id);
  const full = filePath(row.owner_type, row.stored_name);
  if (!fs.existsSync(full)) throw ApiError.notFound('The file is missing from the uploads folder');
  return { doc: { mimeType: row.mime_type, originalName: row.original_name }, full };
}

async function remove(user, id) {
  const row = await findRow(id);
  if (!row) throw ApiError.notFound('Not found');
  const facts = await visibleFacts(user, row.owner_type, row.owner_id);
  if (!access.canDelete(user, row.owner_type, facts, { uploadedBy: row.uploaded_by })) throw ApiError.forbidden('You cannot remove this file');
  await pool.query('DELETE FROM attachments WHERE id = $1', [id]);
  await fs.promises.unlink(filePath(row.owner_type, row.stored_name)).catch(() => {});
}

module.exports = { list, upload, file, remove, MAX_PER_OWNER };
