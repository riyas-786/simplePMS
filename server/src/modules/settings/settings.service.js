const { pool, tx, camel, json } = require('../../db');
const ApiError = require('../../utils/ApiError');

// Must match the column defaults in db/schema.sql.
const DEFAULTS = {
  reminders: { enabled: false, daysBefore: 3, overdueEnabled: true, overdueEveryDays: 7, countryCode: '', paymentNote: '' },
  billing: { invoiceLeadDays: 15, lateFee: { enabled: false, mode: 'flat', value: 0, graceDays: 5 } },
};

const isPlain = (v) => v && typeof v === 'object' && !Array.isArray(v);

// { a: { b: 1, c: 2 } } + { a: { b: 9 } } = { a: { b: 9, c: 2 } }
function merge(base, patch) {
  const out = { ...base };
  for (const [k, v] of Object.entries(patch || {})) {
    if (v === undefined) continue;
    out[k] = isPlain(v) && isPlain(base && base[k]) ? merge(base[k], v) : v;
  }
  return out;
}

function shape(row) {
  const { id: _id, reminders, billing, ...rest } = row;
  return { ...camel(rest), reminders: merge(DEFAULTS.reminders, reminders), billing: merge(DEFAULTS.billing, billing) };
}

async function getSettings() {
  await pool.query('INSERT INTO settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING');
  return shape((await pool.query('SELECT * FROM settings WHERE id = 1')).rows[0]);
}

async function update(patch) {
  await getSettings(); // makes sure the row exists
  return tx(async (client) => {
    const row = (await client.query('SELECT * FROM settings WHERE id = 1 FOR UPDATE')).rows[0];
    const current = shape(row);

    const reminders = merge(current.reminders, patch.reminders);
    const billing = merge(current.billing, patch.billing);
    if (billing.lateFee.mode === 'percent' && billing.lateFee.value > 100) {
      throw ApiError.badRequest('A percentage late fee cannot exceed 100');
    }

    const saved = await client.query(
      'UPDATE settings SET company_name = $1, currency = $2, reminders = $3, billing = $4 WHERE id = 1 RETURNING *',
      [
        patch.companyName !== undefined ? patch.companyName.trim() : current.companyName,
        patch.currency !== undefined ? patch.currency.trim().toUpperCase() : current.currency,
        json(reminders),
        json(billing),
      ]
    );
    return shape(saved.rows[0]);
  });
}

module.exports = { getSettings, update };
