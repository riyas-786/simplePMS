const { pool, tx } = require('../../db');
const ApiError = require('../../utils/ApiError');
const env = require('../../config/env');
const { signAccessToken, signRefreshToken, verifyRefreshToken, hashToken } = require('../../utils/tokens');
const users = require('../users/users.store');
const { uuid } = require('../../utils/validators');

const MAX_SESSIONS = 5; // a person can be signed in on this many devices at once

// Makes a new pair of tokens and remembers the refresh token (hashed). Runs inside the caller's transaction.
async function issueTokens(user, client) {
  const accessToken = signAccessToken(user);
  const refreshToken = signRefreshToken(user);
  const expiresAt = new Date(Date.now() + env.refreshTtlDays * 24 * 60 * 60 * 1000);

  await client.query('DELETE FROM refresh_tokens WHERE user_id = $1 AND expires_at <= now()', [user.id]);
  // Keep only the newest sessions, so there are never more than MAX_SESSIONS after adding this one.
  await client.query(
    `DELETE FROM refresh_tokens
     WHERE user_id = $1
       AND id NOT IN (SELECT id FROM refresh_tokens WHERE user_id = $1 ORDER BY id DESC LIMIT $2)`,
    [user.id, MAX_SESSIONS - 1]
  );
  await client.query('INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES ($1, $2, $3)', [
    user.id,
    hashToken(refreshToken),
    expiresAt,
  ]);
  return { accessToken, refreshToken };
}

async function login(email, password) {
  const row = await users.findRowByEmail(email);
  // Same error for unknown email and wrong password to avoid user enumeration.
  if (!row || !(await users.checkPassword(password, row.password_hash))) {
    throw ApiError.unauthorized('Invalid email or password');
  }
  if (!row.is_active) throw ApiError.forbidden('Account is deactivated');

  const user = users.toUser(row);
  const tokens = await tx((client) => issueTokens(user, client));
  return { user, ...tokens };
}

async function refresh(refreshToken) {
  if (!refreshToken) throw ApiError.unauthorized('Missing refresh token');

  let payload;
  try {
    payload = verifyRefreshToken(refreshToken);
  } catch {
    throw ApiError.unauthorized('Invalid or expired refresh token');
  }
  if (!uuid.safeParse(payload.sub).success) throw ApiError.unauthorized('Invalid or expired refresh token');

  const user = await users.findById(payload.sub);
  if (!user || !user.isActive) throw ApiError.unauthorized('Account not available');

  const hash = hashToken(refreshToken);
  const tokens = await tx(async (client) => {
    // Each refresh token works once. Deleting it is the check, so two requests at the same moment cannot both win.
    const used = await client.query('DELETE FROM refresh_tokens WHERE user_id = $1 AND token_hash = $2 RETURNING id', [user.id, hash]);
    if (used.rowCount === 0) return null;
    return issueTokens(user, client);
  });

  if (!tokens) {
    // A valid but unrecognised token means it was already used: possible theft. Sign the person out everywhere.
    await pool.query('DELETE FROM refresh_tokens WHERE user_id = $1', [user.id]);
    throw ApiError.unauthorized('Refresh token reuse detected, please sign in again');
  }
  return { user, ...tokens };
}

async function logout(refreshToken) {
  if (!refreshToken) return;
  try {
    const payload = verifyRefreshToken(refreshToken);
    if (!uuid.safeParse(payload.sub).success) return;
    await pool.query('DELETE FROM refresh_tokens WHERE user_id = $1 AND token_hash = $2', [payload.sub, hashToken(refreshToken)]);
  } catch {
    // Token already invalid: nothing to revoke.
  }
}

async function changePassword(userId, currentPassword, newPassword) {
  const row = await users.findRowById(userId);
  if (!row || !(await users.checkPassword(currentPassword, row.password_hash))) {
    throw ApiError.badRequest('Current password is incorrect');
  }
  const passwordHash = await users.hashPassword(newPassword);
  const user = users.toUser(row);
  const tokens = await tx(async (client) => {
    await client.query('UPDATE users SET password_hash = $1 WHERE id = $2', [passwordHash, userId]);
    await client.query('DELETE FROM refresh_tokens WHERE user_id = $1', [userId]); // sign out everywhere
    return issueTokens(user, client);
  });
  return { user, ...tokens };
}

module.exports = { login, refresh, logout, changePassword };
