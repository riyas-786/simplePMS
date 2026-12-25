// Pure billing rules: no database access, so they can be unit-tested (see test/billing.test.js).
//
// The rent is quoted per day, per month or per year (lease.rentPeriod; monthly if not set). A billing period
// (1, 3, 6 or 12 months) is charged:
//   monthly: rentAmount x months in the period
//   yearly:  rentAmount / 12 x months in the period
//   daily:   rentAmount x the number of days in the period
// A shorter first or last period is charged pro rata (for daily rent that is simply fewer days).
const { DAY_MS, addDaysUtc, addMonthsUtc } = require('../../utils/dates');
const { round2 } = require('../../utils/money');

const FREQ_MONTHS = { monthly: 1, quarterly: 3, semiannual: 6, annual: 12 };

// First occurrence of `dueDay` on or after the period start.
function dueDateFor(periodStart, dueDay) {
  const y = periodStart.getUTCFullYear();
  const m = periodStart.getUTCMonth();
  let due = new Date(Date.UTC(y, m, dueDay));
  if (due < periodStart) due = new Date(Date.UTC(y, m + 1, dueDay));
  return due;
}

// Rent (per lease.rentPeriod) in force on `date`, honouring rent changes made through lease renewals.
function rentAt(lease, date) {
  const renewals = lease.renewals || [];
  let rent = renewals.length ? renewals[0].previousRentAmount : lease.rentAmount;
  for (const r of renewals) {
    if (date >= r.effectiveFrom) rent = r.newRentAmount;
  }
  return rent;
}

function periodAmount(rent, rentPeriod, months, fraction, days) {
  if (rentPeriod === 'daily') return round2(rent * days);
  if (rentPeriod === 'yearly') return round2((rent / 12) * months * fraction);
  return round2(rent * months * fraction);
}

function buildPeriod(lease, index) {
  const months = FREQ_MONTHS[lease.paymentFrequency] || 1;
  // Always anchored on the lease start date so month-end clamping never drifts.
  const periodStart = addMonthsUtc(lease.startDate, index * months);
  const nextStart = addMonthsUtc(lease.startDate, (index + 1) * months);
  const fullEnd = addDaysUtc(nextStart, -1);
  const periodEnd = fullEnd > lease.endDate ? lease.endDate : fullEnd;

  const fullDays = Math.round((nextStart - periodStart) / DAY_MS);
  const days = Math.round((periodEnd - periodStart) / DAY_MS) + 1;
  const fraction = days >= fullDays ? 1 : days / fullDays;

  return {
    index,
    periodStart,
    periodEnd,
    dueDate: dueDateFor(periodStart, lease.dueDay || 1),
    amount: periodAmount(rentAt(lease, periodStart), lease.rentPeriod, months, fraction, days),
    prorated: fraction < 1,
  };
}

// Periods that should have an invoice by now:
//  - start on or before `horizon` (today + lead days)
//  - end on or after `notBefore` (so periods that ended before the lease was activated are never back-billed)
function periodsToBill(lease, { horizon, notBefore }) {
  const periods = [];
  for (let i = 0; i < 600; i += 1) {
    const p = buildPeriod(lease, i);
    if (p.periodStart > lease.endDate || p.periodStart > horizon) break;
    if (p.periodEnd >= notBefore) periods.push(p);
  }
  return periods;
}

function lateFeeAmount(rule, rentSubtotal) {
  if (!rule || !rule.enabled || !(rule.value > 0)) return 0;
  return rule.mode === 'percent' ? round2((rentSubtotal * rule.value) / 100) : round2(rule.value);
}

module.exports = { FREQ_MONTHS, dueDateFor, rentAt, buildPeriod, periodsToBill, lateFeeAmount };
