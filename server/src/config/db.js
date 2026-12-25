const { pool } = require('../db');

// Checks that PostgreSQL answers and that the tables exist. Throws with a plain-words reason if not.
async function connectDb() {
  const { rows } = await pool.query("SELECT to_regclass('public.users') AS users, to_regclass('public.settings') AS settings");
  if (!rows[0].users || !rows[0].settings) {
    const err = new Error('The database has no tables yet.');
    err.code = 'NO_TABLES';
    throw err;
  }
  console.log('PostgreSQL connected');
}

// Turns the usual start-up problems into advice a person can follow.
function explain(err) {
  if (err.code === 'NO_TABLES') return 'The database "simplepms" is empty. Run server\\db\\schema.sql in pgAdmin (Query Tool), or run init-db.bat.';
  if (err.code === '28P01') return 'PostgreSQL refused the password. Check the password in DATABASE_URL (server\\.env).';
  if (err.code === '3D000') return 'There is no database with that name. In pgAdmin: right-click Databases > Create > Database, name it simplepms.';
  if (err.code === 'ECONNREFUSED' || err.code === 'ETIMEDOUT')
    return 'Cannot reach PostgreSQL. Is it running? (Win + R, type services.msc, find "postgresql-x64-17", Start.) Check the port (normally 5432) in DATABASE_URL.';
  return err.message;
}

module.exports = connectDb;
module.exports.explain = explain;
