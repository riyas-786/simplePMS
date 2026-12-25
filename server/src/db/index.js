const { Pool, types } = require('pg');
const env = require('../config/env');

// PostgreSQL sends NUMERIC (money) and BIGINT (counts) as text. The program works with numbers.
types.setTypeParser(1700, (v) => Number(v));
types.setTypeParser(20, (v) => Number(v));

const pool = new Pool({ connectionString: env.databaseUrl, max: 10 });
pool.on('error', (err) => console.error('[db] connection problem:', err.message));

// Runs fn(client) inside one transaction: everything inside it happens, or nothing does.
async function tx(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

// ---- row <-> JSON helpers -------------------------------------------------------------------------------
const camelKey = (k) => k.replace(/_([a-z0-9])/g, (_, c) => c.toUpperCase());

// Leaves out empty (null) values, like the old database left out fields that were never set.
function compact(obj) {
  const out = {};
  for (const [k, v] of Object.entries(obj)) if (v !== null && v !== undefined) out[k] = v;
  return out;
}

// snake_case columns -> camelCase names, without the empty ones.
function camel(row) {
  if (!row) return row;
  const out = {};
  for (const [k, v] of Object.entries(row)) if (v !== null && v !== undefined) out[camelKey(k)] = v;
  return out;
}

// ---- small query builders (table and column names always come from the code, never from a request) --------
const NO_TRIM = new Set(['password_hash', 'token_hash']);
const prep = (cols) =>
  Object.entries(cols)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => [k, typeof v === 'string' && !NO_TRIM.has(k) ? v.trim() : v]);

// JSONB columns need real JSON text (a plain JS array would be sent as a PostgreSQL array).
const json = (value) => JSON.stringify(value);

async function insert(table, cols, exec = pool) {
  const entries = prep(cols);
  const sql = entries.length
    ? `INSERT INTO ${table} (${entries.map(([k]) => k).join(', ')}) VALUES (${entries.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING *`
    : `INSERT INTO ${table} DEFAULT VALUES RETURNING *`;
  return (await exec.query(sql, entries.map(([, v]) => v))).rows[0];
}

// Changes only the columns that are given (undefined = leave alone, null = clear). Returns the row, or null if no such id.
async function update(table, id, cols, exec = pool) {
  const entries = prep(cols);
  if (!entries.length) return (await exec.query(`SELECT * FROM ${table} WHERE id = $1`, [id])).rows[0] || null;
  const sets = entries.map(([k], i) => `${k} = $${i + 1}`).join(', ');
  const sql = `UPDATE ${table} SET ${sets} WHERE id = $${entries.length + 1} RETURNING *`;
  return (await exec.query(sql, [...entries.map(([, v]) => v), id])).rows[0] || null;
}

// Builds a WHERE clause step by step: f.add('status = ?', value) ... f.where()
function filter() {
  const parts = [];
  const params = [];
  return {
    params,
    add(sql, ...values) {
      let text = sql;
      for (const v of values) {
        params.push(v);
        text = text.replace('?', `$${params.length}`);
      }
      parts.push(text);
    },
    where: () => (parts.length ? `WHERE ${parts.join(' AND ')}` : ''),
  };
}

module.exports = { pool, tx, camel, compact, insert, update, json, filter };
