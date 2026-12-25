const fs = require('fs');
const path = require('path');
const { pool } = require('../../db');
const env = require('../../config/env');

// Where a stored file lives. Returns null for anything that would point outside the uploads folder.
function storedPath(ownerType, storedName) {
  const root = path.resolve(env.uploadDir);
  const full = path.resolve(root, ownerType, storedName);
  return full.startsWith(root + path.sep) ? full : null;
}

// When a lease or a tenant is deleted, its files go with it.
async function removeAllFor(ownerType, ownerId, exec = pool) {
  const { rows } = await exec.query('SELECT stored_name FROM attachments WHERE owner_type = $1 AND owner_id = $2', [ownerType, ownerId]);
  for (const r of rows) {
    const full = storedPath(ownerType, r.stored_name);
    if (full) await fs.promises.unlink(full).catch(() => {});
  }
  await exec.query('DELETE FROM attachments WHERE owner_type = $1 AND owner_id = $2', [ownerType, ownerId]);
}

module.exports = { removeAllFor, storedPath };
