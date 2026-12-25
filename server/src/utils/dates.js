const DAY_MS = 24 * 60 * 60 * 1000;

const startOfDayUtc = (d = new Date()) => {
  const x = new Date(d);
  x.setUTCHours(0, 0, 0, 0);
  return x;
};

const startOfTodayUtc = () => startOfDayUtc(new Date());

// Last millisecond of the given day, so a "to" date includes everything that happened on it.
const endOfDayUtc = (d = new Date()) => new Date(startOfDayUtc(d).getTime() + DAY_MS - 1);

const addDaysUtc = (date, days) => new Date(date.getTime() + days * DAY_MS);

// Adds calendar months in UTC, clamping to the last day of short months (Jan 31 + 1 month = Feb 28/29).
function addMonthsUtc(date, months) {
  const y = date.getUTCFullYear();
  const m = date.getUTCMonth() + months;
  const d = date.getUTCDate();
  const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(d, lastDay)));
}

const isoDate = (d) => d.toISOString().slice(0, 10);

module.exports = { DAY_MS, startOfDayUtc, endOfDayUtc, startOfTodayUtc, addDaysUtc, addMonthsUtc, isoDate };
