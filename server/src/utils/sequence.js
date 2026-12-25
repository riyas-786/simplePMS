const { pool } = require('../db');

// Returns e.g. "INV-2026-00042". Numbering restarts each calendar year.
// Pass a transaction client as `exec` to take the number inside a transaction (a rolled-back number is not lost).
async function nextNumber(prefix, date = new Date(), exec = pool) {
  const year = date.getUTCFullYear();
  const { rows } = await exec.query(
    `INSERT INTO counters (key, seq) VALUES ($1, 1)
     ON CONFLICT (key) DO UPDATE SET seq = counters.seq + 1
     RETURNING seq`,
    [`${prefix}-${year}`]
  );
  return `${prefix}-${year}-${String(rows[0].seq).padStart(5, '0')}`;
}

module.exports = { nextNumber };
