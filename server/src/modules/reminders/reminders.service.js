const { pool, tx, json } = require('../../db');
const mailer = require('../../utils/mailer');
const ApiError = require('../../utils/ApiError');
const { startOfTodayUtc, startOfDayUtc, addDaysUtc } = require('../../utils/dates');
const { getSettings } = require('../settings/settings.service');
const { decide, buildMessage, escapeHtml, whatsappNumber, whatsappUrl } = require('./reminders-core');

const MIN_GAP_MINUTES = 10; // stops a double click from emailing the tenant twice

const PAYABLE = ['open', 'partially_paid'];
const EMAIL_SHAPE = /^\S+@\S+\.\S+$/;

let running = false;

// An invoice with its tenant's contact details.
const SELECT = `
  SELECT i.id, i.invoice_number, i.due_date, i.balance, i.status, i.reminders,
         t.name AS tenant_name, t.email AS tenant_email, t.phone AS tenant_phone
  FROM invoices i JOIN tenants t ON t.id = i.tenant_id`;

// What the reminder rules and the message builder expect.
const toInvoice = (r) => ({
  id: r.id,
  invoiceNumber: r.invoice_number,
  dueDate: r.due_date,
  balance: r.balance,
  status: r.status,
  reminders: r.reminders || {},
});

// Sends every reminder that is due today. Safe to run more than once a day: each reminder is "claimed" in the
// database first, so a second run (or a restart) never sends the same email again.
async function runReminders({ today = startOfTodayUtc() } = {}) {
  const result = { sent: 0, skippedNoEmail: 0, failed: 0, errors: [] };
  const settings = await getSettings();
  const rules = settings.reminders;
  if (!rules.enabled || !mailer.isConfigured() || running) return { ...result, off: !rules.enabled || !mailer.isConfigured() };
  running = true;
  try {
    const horizon = addDaysUtc(today, rules.daysBefore + 1);
    const { rows: candidates } = await pool.query(`${SELECT} WHERE i.status = ANY($1) AND i.balance > 0 AND i.due_date < $2`, [PAYABLE, horizon]);
    for (const row of candidates) {
      const invoice = toInvoice(row);
      const kind = decide(invoice, rules, today);
      if (!kind) continue;
      const to = row.tenant_email;
      if (!to || !EMAIL_SHAPE.test(to)) {
        result.skippedNoEmail += 1;
        continue;
      }

      // Claim first: swap the invoice's reminder record only if nobody changed it since we read it.
      // Only one run can win. The email is sent after, and the claim is given back if sending fails.
      const before = invoice.reminders;
      const claimed =
        kind === 'upcoming'
          ? { ...before, upcomingAt: new Date().toISOString() }
          : { ...before, lastOverdueAt: today.toISOString(), overdueCount: (before.overdueCount || 0) + 1 };
      const won = await pool.query('UPDATE invoices SET reminders = $2 WHERE id = $1 AND status = ANY($4) AND reminders = $3::jsonb', [
        row.id, json(claimed), json(before), PAYABLE,
      ]);
      if (!won.rowCount) continue;

      try {
        const message = buildMessage({ kind, company: settings.companyName, currency: settings.currency, tenantName: row.tenant_name, invoice, paymentNote: rules.paymentNote, today });
        await mailer.send({ to, ...message });
        result.sent += 1;
        await pool
          .query("UPDATE invoices SET reminders = jsonb_set(reminders, '{lastSentAt}', to_jsonb($2::text)) WHERE id = $1", [row.id, new Date().toISOString()])
          .catch(() => {});
      } catch (err) {
        await pool.query('UPDATE invoices SET reminders = $2 WHERE id = $1', [row.id, json(before)]);
        result.failed += 1;
        if (result.errors.length < 3 && !result.errors.includes(err.message)) result.errors.push(err.message);
      }
    }
    return result;
  } finally {
    running = false;
  }
}

const status = async () => {
  const { reminders } = await getSettings();
  return { configured: mailer.isConfigured(), from: mailer.isConfigured() ? mailer.from() : null, host: mailer.isConfigured() ? mailer.host() : null, enabled: reminders.enabled };
};

async function sendTest(to) {
  if (!EMAIL_SHAPE.test(to || '')) throw new ApiError(400, 'Enter a valid email address.');
  const { companyName } = await getSettings();
  try {
    await mailer.send({
      to,
      subject: `Test email from ${companyName}`,
      text: `This is a test from ${companyName}. Email is working, so rent reminders can be sent.`,
      html: `<p>This is a test from ${escapeHtml(companyName)}. Email is working, so rent reminders can be sent.</p>`,
    });
  } catch (err) {
    throw new ApiError(502, err.message);
  }
}

// A reminder for one invoice, sent right now by a person (whatever the schedule says).
async function remindOne(id, { now = new Date() } = {}) {
  if (!mailer.isConfigured()) throw new ApiError(409, 'Email is not set up on this computer yet. An administrator can set it up (see SETUP-WINDOWS.md).');
  const row = (await pool.query(`${SELECT} WHERE i.id = $1`, [id])).rows[0];
  if (!row) throw new ApiError(404, 'Invoice not found');
  if (!PAYABLE.includes(row.status) || !(row.balance > 0)) throw new ApiError(409, 'Nothing is owed on this invoice, so there is nothing to remind about.');
  if (!row.tenant_email || !EMAIL_SHAPE.test(row.tenant_email)) {
    throw new ApiError(409, `${row.tenant_name || 'The tenant'} has no email address. Add one on the tenant's record first.`);
  }
  const last = row.reminders && row.reminders.lastSentAt;
  if (last && now - new Date(last) < MIN_GAP_MINUTES * 60 * 1000) {
    throw new ApiError(409, `A reminder was just sent (${Math.max(1, Math.round((now - new Date(last)) / 60000))} min ago). Wait a few minutes before sending another.`);
  }

  const settings = await getSettings();
  const today = startOfDayUtc(now);
  const overdue = new Date(row.due_date) < today;
  const kind = overdue ? 'overdue' : 'upcoming';
  const message = buildMessage({ kind, company: settings.companyName, currency: settings.currency, tenantName: row.tenant_name, invoice: toInvoice(row), paymentNote: settings.reminders.paymentNote, today });
  try {
    await mailer.send({ to: row.tenant_email, ...message });
  } catch (err) {
    throw new ApiError(502, err.message);
  }
  // Counts as the scheduled reminder too, so the nightly run does not repeat it today.
  await tx(async (client) => {
    const current = (await client.query('SELECT reminders FROM invoices WHERE id = $1 FOR UPDATE', [id])).rows[0].reminders || {};
    const next = { ...current, lastSentAt: now.toISOString() };
    if (overdue) {
      next.lastOverdueAt = today.toISOString();
      next.overdueCount = (current.overdueCount || 0) + 1;
    } else {
      next.upcomingAt = now.toISOString();
    }
    await client.query('UPDATE invoices SET reminders = $2 WHERE id = $1', [id, json(next)]);
  });
  return { sentTo: row.tenant_email, kind };
}

// A WhatsApp link with the reminder already written. Staff open it and press Send themselves.
async function whatsappFor(id, { now = new Date() } = {}) {
  const row = (await pool.query(`${SELECT} WHERE i.id = $1`, [id])).rows[0];
  if (!row) throw new ApiError(404, 'Invoice not found');
  if (!PAYABLE.includes(row.status) || !(row.balance > 0)) throw new ApiError(409, 'Nothing is owed on this invoice, so there is nothing to remind about.');
  const settings = await getSettings();
  const number = whatsappNumber(row.tenant_phone, settings.reminders.countryCode);
  if (!number) {
    throw new ApiError(409, `${row.tenant_name || 'The tenant'}'s phone number (${row.tenant_phone || 'none'}) cannot be used for WhatsApp. Write it with the country code, like +971 50 123 4567, or set the default country code in Settings.`);
  }
  const today = startOfDayUtc(now);
  const kind = new Date(row.due_date) < today ? 'overdue' : 'upcoming';
  const { text } = buildMessage({ kind, company: settings.companyName, currency: settings.currency, tenantName: row.tenant_name, invoice: toInvoice(row), paymentNote: settings.reminders.paymentNote, today, automatic: false });
  return { to: number, url: whatsappUrl(number, text), kind };
}

module.exports = { runReminders, status, sendTest, remindOne, whatsappFor };
