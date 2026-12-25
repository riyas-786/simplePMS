const test = require('node:test');
const assert = require('node:assert/strict');
const { addMonthsUtc } = require('../src/utils/dates');
const { dueDateFor, periodsToBill, lateFeeAmount } = require('../src/modules/invoices/billing');

const d = (s) => new Date(s);
const iso = (x) => x.toISOString().slice(0, 10);
const baseLease = (over = {}) => ({
  startDate: d('2026-01-01'),
  endDate: d('2026-12-31'),
  rentAmount: 1000,
  paymentFrequency: 'monthly',
  dueDay: 1,
  renewals: [],
  ...over,
});
const all = { horizon: d('2030-01-01'), notBefore: d('2000-01-01') };

test('addMonthsUtc clamps to month end and does not drift', () => {
  assert.equal(iso(addMonthsUtc(d('2026-01-31'), 1)), '2026-02-28');
  assert.equal(iso(addMonthsUtc(d('2024-01-31'), 1)), '2024-02-29');
  assert.equal(iso(addMonthsUtc(d('2026-01-31'), 2)), '2026-03-31');
  assert.equal(iso(addMonthsUtc(d('2026-11-15'), 3)), '2027-02-15');
});

test('monthly lease for one year produces 12 whole periods', () => {
  const periods = periodsToBill(baseLease(), all);
  assert.equal(periods.length, 12);
  assert.equal(iso(periods[0].periodStart), '2026-01-01');
  assert.equal(iso(periods[0].periodEnd), '2026-01-31');
  assert.equal(iso(periods[11].periodStart), '2026-12-01');
  assert.equal(iso(periods[11].periodEnd), '2026-12-31');
  assert.ok(periods.every((p) => p.amount === 1000 && !p.prorated));
});

test('quarterly lease bills 3 months of rent per period', () => {
  const periods = periodsToBill(baseLease({ paymentFrequency: 'quarterly' }), all);
  assert.equal(periods.length, 4);
  assert.equal(iso(periods[1].periodStart), '2026-04-01');
  assert.equal(iso(periods[1].periodEnd), '2026-06-30');
  assert.ok(periods.every((p) => p.amount === 3000));
});

test('annual lease bills 12 months in one period', () => {
  const periods = periodsToBill(baseLease({ paymentFrequency: 'annual' }), all);
  assert.equal(periods.length, 1);
  assert.equal(periods[0].amount, 12000);
});

test('mid-month start keeps periods aligned to the start day', () => {
  const lease = baseLease({ startDate: d('2026-01-15'), endDate: d('2027-01-14') });
  const periods = periodsToBill(lease, all);
  assert.equal(periods.length, 12);
  assert.equal(iso(periods[1].periodStart), '2026-02-15');
  assert.equal(iso(periods[1].periodEnd), '2026-03-14');
  assert.equal(iso(periods[11].periodEnd), '2027-01-14');
});

test('due date is the first dueDay on or after the period start', () => {
  assert.equal(iso(dueDateFor(d('2026-01-15'), 15)), '2026-01-15');
  assert.equal(iso(dueDateFor(d('2026-01-15'), 1)), '2026-02-01');
  assert.equal(iso(dueDateFor(d('2026-12-20'), 1)), '2027-01-01');
  assert.equal(iso(dueDateFor(d('2026-03-01'), 1)), '2026-03-01');
});

test('a short final period is prorated by days', () => {
  const lease = baseLease({ endDate: d('2026-01-20'), rentAmount: 3100 });
  const periods = periodsToBill(lease, all);
  assert.equal(periods.length, 1);
  assert.equal(periods[0].prorated, true);
  assert.equal(periods[0].amount, 2000); // 3100 * 20/31
});

test('only periods starting within the horizon are billed', () => {
  const periods = periodsToBill(baseLease(), { horizon: d('2026-02-10'), notBefore: d('2000-01-01') });
  assert.equal(periods.length, 2); // Jan 1 and Feb 1
});

test('periods that ended before activation are never back-billed', () => {
  const periods = periodsToBill(baseLease(), { horizon: d('2030-01-01'), notBefore: d('2026-03-15') });
  assert.equal(periods.length, 10); // March (ends Mar 31) through December
  assert.equal(iso(periods[0].periodStart), '2026-03-01');
});

test('rent changes from a renewal apply only from its effective date', () => {
  const lease = baseLease({
    endDate: d('2027-12-31'),
    rentAmount: 1200,
    renewals: [
      {
        previousEndDate: d('2026-12-31'),
        newEndDate: d('2027-12-31'),
        previousRentAmount: 1000,
        newRentAmount: 1200,
        effectiveFrom: d('2027-01-01'),
      },
    ],
  });
  const periods = periodsToBill(lease, all);
  assert.equal(periods.length, 24);
  assert.equal(periods[11].amount, 1000); // Dec 2026
  assert.equal(periods[12].amount, 1200); // Jan 2027
});

test('late fee: flat, percent, and disabled', () => {
  assert.equal(lateFeeAmount({ enabled: true, mode: 'flat', value: 50 }, 2000), 50);
  assert.equal(lateFeeAmount({ enabled: true, mode: 'percent', value: 5 }, 2000), 100);
  assert.equal(lateFeeAmount({ enabled: false, mode: 'flat', value: 50 }, 2000), 0);
  assert.equal(lateFeeAmount({ enabled: true, mode: 'flat', value: 0 }, 2000), 0);
});

// ---- rent quoted per day, per month or per year ----
const amounts = (lease) => periodsToBill(lease, all).map((p) => p.amount);

test('a rent with no period is a monthly rent, as before', () => {
  assert.deepEqual(amounts(baseLease({ paymentFrequency: 'quarterly' })), [3000, 3000, 3000, 3000]);
  assert.deepEqual(amounts(baseLease({ rentPeriod: 'monthly', paymentFrequency: 'quarterly' })), [3000, 3000, 3000, 3000]);
});

test('a yearly rent is a twelfth of the year each month, and the whole year when billed yearly', () => {
  const monthly = amounts(baseLease({ rentAmount: 12000, rentPeriod: 'yearly' }));
  assert.equal(monthly.length, 12);
  assert.ok(monthly.every((a) => a === 1000));
  assert.deepEqual(amounts(baseLease({ rentAmount: 12000, rentPeriod: 'yearly', paymentFrequency: 'quarterly' })), [3000, 3000, 3000, 3000]);
  assert.deepEqual(amounts(baseLease({ rentAmount: 12000, rentPeriod: 'yearly', paymentFrequency: 'annual' })), [12000]);
  assert.deepEqual(amounts(baseLease({ rentAmount: 25000, rentPeriod: 'yearly', paymentFrequency: 'semiannual' })), [12500, 12500]);
});

test('a yearly rent for a shorter stay is charged pro rata', () => {
  // 1 Jan to 15 Jan, yearly billing: 15 of the 365 days
  const [p] = periodsToBill(baseLease({ endDate: d('2026-01-15'), rentAmount: 36500, rentPeriod: 'yearly', paymentFrequency: 'annual' }), all);
  assert.equal(p.prorated, true);
  assert.equal(p.amount, 1500 * 1); // 36500 / 12 * 12 * 15 / 365
});

test('a daily rent is the rate times the days in each period, so months of different length cost different amounts', () => {
  const lease = baseLease({ rentAmount: 100, rentPeriod: 'daily', endDate: d('2026-03-31') });
  assert.deepEqual(amounts(lease), [3100, 2800, 3100]); // January 31 days, February 28, March 31
  const quarter = periodsToBill(baseLease({ rentAmount: 100, rentPeriod: 'daily', paymentFrequency: 'quarterly', endDate: d('2026-03-31') }), all);
  assert.deepEqual(quarter.map((p) => p.amount), [9000]); // 90 days
});

test('a daily rent for a stay shorter than a billing period charges exactly the nights', () => {
  const [p] = periodsToBill(baseLease({ rentAmount: 250, rentPeriod: 'daily', startDate: d('2026-06-10'), endDate: d('2026-06-16') }), all);
  assert.equal(p.amount, 7 * 250); // 10th to 16th inclusive is 7 days
  assert.equal(p.prorated, true);
  const [leap] = periodsToBill(baseLease({ rentAmount: 99.99, rentPeriod: 'daily', startDate: d('2028-02-01'), endDate: d('2028-02-29') }), all);
  assert.equal(leap.amount, 2899.71); // 29 days, rounded to cents
});

test('a rent change at a renewal keeps the same period', () => {
  const lease = baseLease({
    rentAmount: 200,
    rentPeriod: 'daily',
    endDate: d('2026-04-30'),
    renewals: [{ previousRentAmount: 100, newRentAmount: 200, effectiveFrom: d('2026-03-01') }],
  });
  assert.deepEqual(amounts(lease), [3100, 2800, 6200, 6000]); // 100 a day until February, 200 a day from March
});
