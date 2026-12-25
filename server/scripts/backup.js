// Saves a copy of the database and of the uploaded photos and documents into the backups folder.
// Same kind of backup as the Backups card in Settings and the nightly one, and restore-backup.bat can restore it.
const env = require('../src/config/env');
const { pool } = require('../src/db');
const connectDb = require('../src/config/db');
const core = require('../src/modules/backups/backup-core');

async function main() {
  try {
    await connectDb();
  } catch (err) {
    console.error('Cannot use the PostgreSQL database:', connectDb.explain(err));
    process.exitCode = 1;
    return;
  }
  try {
    const made = await core.createBackup({ db: pool, backupDir: env.backupDir, uploadDir: env.uploadDir, kind: 'manual' });
    const records = Object.values(made.collections).reduce((a, b) => a + b, 0);
    console.log(`Backup saved: ${made.name}`);
    console.log(`  ${records} records and ${made.uploadFiles} files, in ${env.backupDir}`);
  } catch (err) {
    console.error('The backup failed:', err.message);
    process.exitCode = 1;
  } finally {
    await pool.end().catch(() => {});
  }
}

main();
