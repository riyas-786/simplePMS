const test = require('node:test');
const assert = require('node:assert/strict');

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = 'postgresql://unused:unused@127.0.0.1:5432/unused';
process.env.JWT_ACCESS_SECRET = 'a'.repeat(40);
process.env.JWT_REFRESH_SECRET = 'b'.repeat(40);

const { parseCsv, toRecords, csvLine } = require('../src/utils/csv');
const core = require('../src/modules/import/import-core');

test('the CSV reader handles quotes, line breaks, BOM and Excel separators', () => {
  const text = '﻿Name,Notes\r\n"Smith, Jo","said ""hi""\nthen left"\r\n\r\nAli,plain\r\n';
  const { rows } = parseCsv(text);
  assert.deepEqual(rows, [['Name', 'Notes'], ['Smith, Jo', 'said "hi"\nthen left'], ['Ali', 'plain']]);
  assert.deepEqual(parseCsv('a;b\n1;2').rows, [['a', 'b'], ['1', '2']]);
  assert.deepEqual(parseCsv('a\tb\n1\t2').rows, [['a', 'b'], ['1', '2']]);
  assert.deepEqual(parseCsv('a,b\n1,"x;y"').rows, [['a', 'b'], ['1', 'x;y']]);
  assert.throws(() => parseCsv('a,b\n"open,2'), /never closed/);
  assert.equal(csvLine(['a,b', 'c"d', 'e']), '"a,b","c""d",e');
  const { headers, records } = toRecords('Unit number , Monthly Rent\n101,4500\n,\n102,4000');
  assert.deepEqual(headers, ['unitnumber', 'monthlyrent']);
  assert.deepEqual(records.map((r) => r.row), [2, 4]); // the blank line is skipped, row numbers stay as in Excel
});

test('dates, amounts and choices are read the way people write them', () => {
  assert.equal(core.readDate('2026-03-31', 'd').value.toISOString(), '2026-03-31T00:00:00.000Z');
  assert.equal(core.readDate('31/03/2026', 'd').value.toISOString(), '2026-03-31T00:00:00.000Z');
  assert.equal(core.readDate('3.4.2026', 'd').value.toISOString(), '2026-04-03T00:00:00.000Z');
  assert.match(core.readDate('31/02/2026', 'Start').error, /not a real date/);
  assert.match(core.readDate('March 5', 'Start').error, /not a date/);
  assert.match(core.readDate('', 'Start', { required: true }).error, /required/);
  assert.equal(core.readMoney('1,200.50', 'x').value, 1200.5);
  assert.equal(core.readMoney('AED 4,500', 'x').value, 4500);
  assert.match(core.readMoney('12.345', 'Rent').error, /not a valid amount/);
  assert.match(core.readMoney('-5', 'Rent').error, /not a valid amount/);
});

test('headers are matched loosely and missing required columns are named', () => {
  const ok = core.checkHeaders('units', ['property', 'unitnumber', 'monthlyrent', 'colour']);
  assert.deepEqual(ok.missing, []);
  assert.deepEqual(ok.ignored, ['colour']);
  assert.deepEqual(core.checkHeaders('units', ['property', 'unit']).missing, ['Rent']);
  assert.deepEqual(core.checkHeaders('tenants', ['fullname', 'mobile']).missing, []);
  assert.match(core.template('leases').csv, /^Property,Unit number,Tenant email or phone,Start date,End date/);
});

test('rows are checked in plain words', () => {
  const t = core.readRow('tenants', { name: 'Sara', phone: '12', email: 'nope', idType: 'visa', dateOfBirth: '99/99/2000' });
  assert.equal(t.errors.length, 4);
  assert.ok(t.errors.some((e) => /does not look like a phone/.test(e)));
  assert.ok(t.errors.some((e) => /not a valid email/.test(e)));
  assert.ok(t.errors.some((e) => /ID type "visa" must be one of/.test(e)));
  const good = core.readRow('tenants', { name: ' Sara  Ahmed ', phone: '+971 50 123 4567', email: 'SARA@Example.com', idType: 'National ID' });
  assert.deepEqual(good.errors, []);
  assert.equal(good.data.name, 'Sara Ahmed');
  assert.equal(good.data.email, 'sara@example.com');
  assert.equal(good.data.idType, 'national_id');
  const backwards = core.readRow('leases', { property: 'P', unitNumber: '1', tenant: 'a@b.co', startDate: '2026-06-01', endDate: '2026-05-01' });
  assert.deepEqual(backwards.errors, ['End date must be after the start date']);
  const today = new Date('2026-11-21T00:00:00Z');
  const past = core.readRow('leases', { property: 'P', unitNumber: '1', tenant: 'a@b.co', startDate: '2024-01-01', endDate: '2025-01-01' }, { today });
  assert.match(past.errors[0], /cannot be active/);
  const history = core.readRow('leases', { property: 'P', unitNumber: '1', tenant: 'a@b.co', startDate: '2024-01-01', endDate: '2025-01-01', status: 'expired' }, { today });
  assert.deepEqual(history.errors, []);
});

// ---- the whole check and import, with stand-in models ----

const service = require('../src/modules/import/import.service');

test('billFromFor finds the first period starting after today', () => {
  const lease = { startDate: new Date('2026-01-15T00:00:00Z'), endDate: new Date('2026-12-31T00:00:00Z'), paymentFrequency: 'monthly', rentAmount: 1, renewals: [], dueDay: 1 };
  assert.equal(service.billFromFor(lease, new Date('2026-11-21T00:00:00Z')).toISOString().slice(0, 10), '2026-12-15');
  assert.equal(service.billFromFor(lease, new Date('2026-12-20T00:00:00Z')).toISOString().slice(0, 10), '2027-01-01'); // nothing left to bill
});

test('rows: a rent period column (daily, monthly, yearly) is read in plain words', () => {
  const read = (extra) => core.readRow('units', { property: 'P', unitNumber: '1', rent: '1000', ...extra });
  assert.equal(read({}).data.rentPeriod, 'monthly');
  assert.equal(read({ rentPeriod: 'Yearly' }).data.rentPeriod, 'yearly');
  assert.equal(read({ rentPeriod: 'annual' }).data.rentPeriod, 'yearly');
  assert.equal(read({ rentPeriod: 'per day' }).data.rentPeriod, 'daily');
  assert.equal(read({ rentPeriod: 'month' }).data.rentPeriod, 'monthly');
  assert.match(read({ rentPeriod: 'weekly' }).errors[0], /Rent period "weekly" must be one of: daily, monthly, yearly/);
  // a lease with no period typed leaves it open, so the unit's period can be used
  const lease = core.readRow('leases', { property: 'P', unitNumber: '1', tenant: 'a@b.co', startDate: '2026-01-01', endDate: '2026-12-31' });
  assert.equal(lease.data.rentPeriod, undefined);
  assert.equal(lease.data.rentAmount, undefined);
});

test('headers: older files with "Monthly rent" still match; the template says "Rent" and "Rent period"', () => {
  assert.deepEqual(core.checkHeaders('units', ['property', 'unitnumber', 'monthlyrent']).missing, []);
  assert.deepEqual(core.checkHeaders('units', ['property', 'unitnumber', 'yearlyrent', 'period']).missing, []);
  assert.match(core.template('units').csv, /^Property,Unit number,Rent,Rent period/);
});
