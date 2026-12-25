const test = require('node:test');
const assert = require('node:assert/strict');

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = 'postgresql://unused:unused@127.0.0.1:5432/unused';
process.env.JWT_ACCESS_SECRET = 'a'.repeat(40);
process.env.JWT_REFRESH_SECRET = 'b'.repeat(40);
process.env.SMTP_HOST = 'smtp.example.test';
process.env.MAIL_FROM = 'Office <office@example.test>';

const { decide, buildMessage, MAX_OVERDUE_EMAILS } = require('../src/modules/reminders/reminders-core');

const rules = { enabled: true, daysBefore: 3, overdueEnabled: true, overdueEveryDays: 7, paymentNote: '' };
const today = new Date('2026-11-10T00:00:00Z');
const inv = (over = {}) => ({ status: 'open', balance: 500, dueDate: new Date('2026-11-13T00:00:00Z'), invoiceNumber: 'INV-1', reminders: {}, ...over });

test('a reminder is due only inside the window, and only once', () => {
  assert.equal(decide(inv(), rules, today), 'upcoming'); // due in 3 days
  assert.equal(decide(inv({ dueDate: new Date('2026-11-10T00:00:00Z') }), rules, today), 'upcoming'); // due today
  assert.equal(decide(inv({ dueDate: new Date('2026-11-14T00:00:00Z') }), rules, today), null); // 4 days: too early
  assert.equal(decide(inv({ reminders: { upcomingAt: new Date() } }), rules, today), null); // already sent
});

test('nothing is sent when reminders are off, or for paid, void or zero-balance invoices', () => {
  assert.equal(decide(inv(), { ...rules, enabled: false }, today), null);
  for (const status of ['paid', 'void']) assert.equal(decide(inv({ status }), rules, today), null);
  assert.equal(decide(inv({ balance: 0 }), rules, today), null);
  assert.equal(decide(inv({ status: 'partially_paid', balance: 100 }), rules, today), 'upcoming');
});

test('overdue reminders start at once and then repeat every N days, up to a limit', () => {
  const late = new Date('2026-11-05T00:00:00Z');
  assert.equal(decide(inv({ dueDate: late }), rules, today), 'overdue');
  assert.equal(decide(inv({ dueDate: late, reminders: { lastOverdueAt: new Date('2026-11-04T00:00:00Z'), overdueCount: 1 } }), rules, today), null); // 6 days ago
  assert.equal(decide(inv({ dueDate: late, reminders: { lastOverdueAt: new Date('2026-11-03T00:00:00Z'), overdueCount: 1 } }), rules, today), 'overdue'); // 7 days ago
  assert.equal(decide(inv({ dueDate: late, reminders: { lastOverdueAt: new Date('2026-10-01T00:00:00Z'), overdueCount: MAX_OVERDUE_EMAILS } }), rules, today), null);
  assert.equal(decide(inv({ dueDate: late }), { ...rules, overdueEnabled: false }, today), null);
});

test('the message says what is owed, escapes HTML and includes the payment note', () => {
  const m = buildMessage({ kind: 'upcoming', company: 'Sunrise <Homes>', currency: 'AED', tenantName: 'Sara <b>', invoice: inv(), paymentNote: 'Pay at the office.\nOr by bank transfer.', today });
  assert.match(m.subject, /^Rent reminder: .*500\.00.* is due on 13 November 2026 \(INV-1\)$/);
  assert.match(m.text, /Hello Sara <b>,/);
  assert.match(m.text, /Pay at the office\.\nOr by bank transfer\./);
  assert.ok(m.html.includes('Sara &lt;b&gt;') && m.html.includes('Sunrise &lt;Homes&gt;') && !m.html.includes('<b>'));
  assert.ok(m.html.includes('Pay at the office.<br>Or by bank transfer.'));
  const soon = buildMessage({ kind: 'upcoming', company: 'X', currency: 'USD', tenantName: '', invoice: inv({ dueDate: new Date('2026-11-11T00:00:00Z') }), today });
  assert.match(soon.subject, /is due tomorrow/);
  assert.match(soon.text, /^Hello there,/);
  const late = buildMessage({ kind: 'overdue', company: 'X', currency: 'USD', tenantName: 'A', invoice: inv({ dueDate: new Date('2026-11-05T00:00:00Z') }), today });
  assert.match(late.subject, /^Payment overdue: /);
  assert.match(late.text, /5 days late/);
});

// ---- the run, with stand-ins for the database and the mail server ----

// ---- WhatsApp click-to-chat ----
const { whatsappNumber } = require('../src/modules/reminders/reminders-core');

test('phone numbers become WhatsApp numbers', () => {
  assert.equal(whatsappNumber('+971 50 123 4567'), '971501234567');
  assert.equal(whatsappNumber('00971501234567'), '971501234567');
  assert.equal(whatsappNumber('(+44) 7700-900123'), '447700900123');
  assert.equal(whatsappNumber('050 123 4567', '971'), '971501234567');
  assert.equal(whatsappNumber('0501234567', '971'), '971501234567');
  assert.equal(whatsappNumber('971501234567', '971'), '971501234567');
  assert.equal(whatsappNumber('501234567', '971'), '971501234567');
  assert.equal(whatsappNumber('050 123 4567'), null); // no country code known
  assert.equal(whatsappNumber('', '971'), null);
  assert.equal(whatsappNumber('abc', '971'), null);
  assert.equal(whatsappNumber('+12', '971'), null);
});
