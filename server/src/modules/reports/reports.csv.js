const { toCsv } = require('./reports.logic');
const { isoDate } = require('../../utils/dates');

const day = (d) => (d ? isoDate(new Date(d)) : '');

exports.rentRoll = (data) =>
  toCsv(
    [
      { label: 'Property', value: (r) => r.property },
      { label: 'Unit', value: (r) => r.unit },
      { label: 'Tenant', value: (r) => r.tenant },
      { label: 'Lease start', value: (r) => day(r.startDate) },
      { label: 'Lease end', value: (r) => day(r.endDate) },
      { label: 'Billing', value: (r) => r.paymentFrequency },
      { label: 'Monthly rent', value: (r) => r.monthlyRent },
      { label: 'Deposit', value: (r) => r.deposit },
      { label: 'Outstanding', value: (r) => r.outstanding },
      { label: 'Agreed rent', value: (r) => r.rentAmount },
      { label: 'Rent per', value: (r) => ({ daily: 'day', monthly: 'month', yearly: 'year' })[r.rentPeriod] || r.rentPeriod },
    ],
    data.rows
  );

exports.aging = (data) =>
  toCsv(
    [
      { label: 'Invoice', value: (r) => r.invoiceNumber },
      { label: 'Tenant', value: (r) => r.tenant },
      { label: 'Property', value: (r) => r.property },
      { label: 'Unit', value: (r) => r.unit },
      { label: 'Due date', value: (r) => day(r.dueDate) },
      { label: 'Days overdue', value: (r) => r.daysOverdue },
      { label: 'Age bucket', value: (r) => r.bucket },
      { label: 'Balance', value: (r) => r.balance },
    ],
    data.rows
  );

exports.income = (data) => {
  if (data.groupBy === 'month') {
    return toCsv(
      [
        { label: 'Month', value: (r) => r.month },
        { label: 'Collected', value: (r) => r.collected },
        { label: 'Payments', value: (r) => r.payments },
        { label: 'Billed (due in month)', value: (r) => r.billed },
        { label: 'Billed and collected', value: (r) => r.billedCollected },
        { label: 'Collection rate %', value: (r) => r.collectionRate },
      ],
      data.rows
    );
  }
  const nameKey = data.groupBy === 'property' ? 'property' : 'method';
  return toCsv(
    [
      { label: data.groupBy === 'property' ? 'Property' : 'Method', value: (r) => r[nameKey] },
      { label: 'Collected', value: (r) => r.collected },
      { label: 'Payments', value: (r) => r.payments },
    ],
    data.rows
  );
};
