const bcrypt = require('bcryptjs');
const { pool, camel } = require('../../db');

// A user as the rest of the program (and the website) sees it: never includes the password.
function toUser(row) {
  if (!row) return null;
  const { password_hash: _hash, ...rest } = row;
  return camel(rest);
}

const hashPassword = (password) => bcrypt.hash(password, 12);
const checkPassword = (password, hash) => bcrypt.compare(password, hash);

async function findById(id, exec = pool) {
  return toUser((await exec.query('SELECT * FROM users WHERE id = $1', [id])).rows[0]);
}

// The raw row, including password_hash. Only for signing in and changing passwords.
async function findRowByEmail(email, exec = pool) {
  return (await exec.query('SELECT * FROM users WHERE email = $1', [email.toLowerCase().trim()])).rows[0] || null;
}

async function findRowById(id, exec = pool) {
  return (await exec.query('SELECT * FROM users WHERE id = $1', [id])).rows[0] || null;
}

module.exports = { toUser, hashPassword, checkPassword, findById, findRowByEmail, findRowById };
