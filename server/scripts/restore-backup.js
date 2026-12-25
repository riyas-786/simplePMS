// Puts a backup made by simplePMS (the Backups card in Settings, or the nightly one) back into the database.
const env = require('../src/config/env');
const { pool } = require('../src/db');
const connectDb = require('../src/config/db');
const core = require('../src/modules/backups/backup-core');
const { ask } = require('./lib/prompt');

async function main() {
  const list = core.listBackups(env.backupDir);
  if (list.length === 0) {
    console.log(`No backups found in ${env.backupDir}.`);
    console.log('If you have a backup .zip, unzip it into that folder first (the folder inside must be named app-...).');
    process.exitCode = 1;
    return;
  }
  console.log('Backups (newest first):\n');
  list.forEach((b, i) => {
    const when = new Date(b.createdAt).toLocaleString();
    const note = b.restorable ? (b.kind === 'auto' ? '   (nightly)' : '') : '   (old MongoDB version: cannot be restored)';
    console.log(`  ${i + 1}. ${b.name}   ${when}   ${b.records} records, ${b.uploadFiles} files${note}`);
  });
  const pick = Number((await ask('\nNumber of the backup to restore (or press Enter to cancel): ')).trim());
  if (!pick || pick < 1 || pick > list.length) {
    console.log('Nothing was changed.');
    return;
  }
  const chosen = list[pick - 1];
  if (!chosen.restorable) {
    console.log('\nThat backup was made by the old MongoDB version of simplePMS and cannot be restored here. Nothing was changed.');
    process.exitCode = 1;
    return;
  }
  console.log(
    `\nThis REPLACES everything now in simplePMS (people, leases, invoices, payments, photos) with the backup from ${new Date(chosen.createdAt).toLocaleString()}.`
  );
  console.log('Anything entered after that time is lost. Close the simplePMS window first.');
  if ((await ask('Type RESTORE to continue: ')).trim() !== 'RESTORE') {
    console.log('Nothing was changed.');
    return;
  }

  try {
    await connectDb();
  } catch (err) {
    console.error('Cannot use the PostgreSQL database:', connectDb.explain(err));
    process.exitCode = 1;
    return;
  }
  try {
    const safety = await core.createBackup({ db: pool, backupDir: env.backupDir, uploadDir: env.uploadDir, kind: 'manual' });
    console.log(`\nFirst, today's data was saved as ${safety.name}, in case you change your mind.`);
    const done = await core.restoreBackup({ db: pool, backupDir: env.backupDir, name: chosen.name, uploadDir: env.uploadDir });
    const total = Object.values(done.collections).reduce((a, b) => a + b, 0);
    console.log(`Restored ${total} records and ${done.uploadFiles} files. Start simplePMS again.`);
  } catch (err) {
    console.error('\nThe restore failed:', err.message);
    console.error('Your data was not changed (the restore is all or nothing).');
    process.exitCode = 1;
  } finally {
    await pool.end().catch(() => {});
  }
}

main().then(() => process.exit(process.exitCode || 0));
