// Gets the database ready: creates the database "simplepms" if it does not exist yet, then creates the tables.
// Safe to run again: it only adds what is missing. setup.bat runs it.
const fs = require('fs');
const path = require('path');
const { Client } = require('pg');
const env = require('../src/config/env');
const { pool } = require('../src/db');
const connectDb = require('../src/config/db');

// "There is no database with that name": make it, using the built-in "postgres" database to do so.
async function createDatabaseIfMissing() {
  try {
    await pool.query('SELECT 1');
    return;
  } catch (err) {
    if (err.code !== '3D000') throw err;
  }
  const url = new URL(env.databaseUrl);
  const name = decodeURIComponent(url.pathname.slice(1));
  if (!/^[A-Za-z0-9_]+$/.test(name)) throw new Error(`The database name "${name}" in DATABASE_URL has unusual characters. Use letters, digits and _ only.`);
  url.pathname = '/postgres';
  const admin = new Client({ connectionString: url.toString() });
  await admin.connect();
  try {
    await admin.query(`CREATE DATABASE "${name}"`);
  } finally {
    await admin.end();
  }
  console.log(`Created the database "${name}".`);
}

async function main() {
  try {
    await createDatabaseIfMissing();
    await pool.query(fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8'));
  } catch (err) {
    console.error('Could not set up the database:', connectDb.explain(err));
    process.exitCode = 1;
    return;
  }
  const { rows } = await pool.query("SELECT count(*) AS n FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'");
  console.log(`The database is ready (${rows[0].n} tables).`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
