const cron = require('node-cron');
const env = require('../config/env');
const leasesService = require('../modules/leases/leases.service');
const remindersService = require('../modules/reminders/reminders.service');
const backupsService = require('../modules/backups/backups.service');
const invoicesService = require('../modules/invoices/invoices.service');

// Order matters: expire finished leases first so we don't invoice them.
async function runDaily() {
  try {
    const expired = await leasesService.expireDue();
    if (expired) console.log(`[jobs] expired ${expired} lease(s)`);
  } catch (err) {
    console.error('[jobs] lease expiry failed:', err);
  }

  try {
    const { leases, created } = await invoicesService.generateAll();
    if (created) console.log(`[jobs] created ${created} invoice(s) across ${leases} active lease(s)`);
  } catch (err) {
    console.error('[jobs] invoice generation failed:', err);
  }

  try {
    const applied = await invoicesService.applyLateFees();
    if (applied) console.log(`[jobs] applied ${applied} late fee(s)`);
  } catch (err) {
    console.error('[jobs] late fees failed:', err);
  }

  try {
    const r = await remindersService.runReminders();
    if (r.sent || r.failed) console.log(`[jobs] reminder emails: ${r.sent} sent, ${r.failed} failed${r.errors.length ? ` (${r.errors[0]})` : ''}`);
  } catch (err) {
    console.error('[jobs] reminder emails failed:', err);
  }
}

// Every night: a full backup, keeping the newest few. Runs after the daily billing so it includes new invoices.
async function runNightlyBackup() {
  try {
    const made = await backupsService.create({ kind: 'auto' });
    console.log(`[jobs] backup saved: ${made.name}`);
  } catch (err) {
    console.error('[jobs] nightly backup failed:', err);
  }
}

function startJobs() {
  const options = env.timezone ? { timezone: env.timezone } : undefined;
  cron.schedule('10 0 * * *', runDaily, options); // daily at 00:10
  cron.schedule('30 2 * * *', runNightlyBackup, options); // daily at 02:30
  runDaily(); // also catch up on startup
}

module.exports = { startJobs, runDaily, runNightlyBackup };
