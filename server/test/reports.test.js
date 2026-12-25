const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../src/modules/reports/reports.logic');

const d = (s) => new Date(s);

test('percent and occupancy rate handle empty and fractional cases', () => {
  assert.equal(L.occupancyRate(8, 10), 80);
  assert.equal(L.occupancyRate(1, 3), 33.3);
  assert.equal(L.occupancyRate(0, 0), 0);
  assert.equal(L.percent(50, 200), 25);
  assert.equal(L.percent(5, 0), null);
});

test('ageing buckets cover every day count without gaps', () => {
  const key = (n) => L.bucketFor(n).key;
  assert.equal(key(-10), 'current');
  assert.equal(key(0), 'current');
  assert.equal(key(1), 'd1_30');
  assert.equal(key(30), 'd1_30');
  assert.equal(key(31), 'd31_60');
  assert.equal(key(60), 'd31_60');
  assert.equal(key(61), 'd61_90');
  assert.equal(key(90), 'd61_90');
  assert.equal(key(91), 'd90_plus');
  assert.equal(key(900), 'd90_plus');
  for (let n = -5; n < 400; n += 1) assert.ok(L.bucketFor(n), `no bucket for ${n}`);
});

test('daysOverdue counts whole days from the due date', () => {
  const today = d('2026-03-31');
  assert.equal(L.daysOverdue(d('2026-03-31'), today), 0);
  assert.equal(L.daysOverdue(d('2026-03-01'), today), 30);
  assert.equal(L.daysOverdue(d('2026-04-10'), today), -10);
});

test('buildAging totals, buckets, tenants and rows', () => {
  const today = d('2026-03-31');
  const mk = (invoiceNumber, tid, name, due, balance) => ({
    invoiceNumber,
    tenant: { _id: tid, name },
    unit: { unitNumber: '1A', property: { name: 'Palm Court' } },
    dueDate: d(due),
    balance,
  });
  const result = L.buildAging(
    [
      mk('INV-1', 't1', 'Amira', '2026-04-05', 1000), // not yet due
      mk('INV-2', 't1', 'Amira', '2026-03-10', 500), // 21 days
      mk('INV-3', 't2', 'Ben', '2026-02-01', 700.5), // 58 days
      mk('INV-4', 't2', 'Ben', '2025-11-01', 300.25), // 150 days
      mk('INV-5', 't3', 'Chen', '2026-03-01', 200), // 30 days
    ],
    today
  );

  assert.equal(result.count, 5);
  assert.equal(result.total, 2700.75);
  assert.equal(result.overdueTotal, 1700.75);

  const by = Object.fromEntries(result.buckets.map((b) => [b.key, b]));
  assert.deepEqual([by.current.count, by.current.amount], [1, 1000]);
  assert.deepEqual([by.d1_30.count, by.d1_30.amount], [2, 700]);
  assert.deepEqual([by.d31_60.count, by.d31_60.amount], [1, 700.5]);
  assert.deepEqual([by.d61_90.count, by.d61_90.amount], [0, 0]);
  assert.deepEqual([by.d90_plus.count, by.d90_plus.amount], [1, 300.25]);

  assert.deepEqual(result.tenants.map((t) => t.name), ['Amira', 'Ben', 'Chen']);
  assert.equal(result.tenants[0].total, 1500);
  assert.equal(result.tenants[1].oldestDaysOverdue, 150);

  assert.equal(result.rows[0].invoiceNumber, 'INV-4'); // oldest first
  assert.equal(result.rows.find((r) => r.invoiceNumber === 'INV-1').daysOverdue, 0);
  assert.equal(result.rows[0].property, 'Palm Court');

  assert.equal(L.buildAging([], today).total, 0);
  assert.equal(L.buildAging(
    [mk('A', 't1', 'A', '2026-01-01', 1), mk('B', 't2', 'B', '2026-01-01', 2)], today, 1
  ).tenants.length, 1);
});

test('monthKeys spans year boundaries inclusively', () => {
  assert.deepEqual(L.monthKeys(d('2025-11-15'), d('2026-02-03')), ['2025-11', '2025-12', '2026-01', '2026-02']);
  assert.deepEqual(L.monthKeys(d('2026-05-01'), d('2026-05-31')), ['2026-05']);
  assert.equal(L.monthKeys(d('2025-11-01'), d('2026-10-29')).length, 12);
});

test('default income window is the last 12 calendar months', () => {
  assert.equal(L.defaultIncomeFrom(d('2026-10-29')).toISOString().slice(0, 10), '2025-11-01');
  assert.equal(L.defaultIncomeFrom(d('2026-01-15')).toISOString().slice(0, 10), '2025-02-01');
});

test('fillMonthly fills empty months with zeros and computes collection rate', () => {
  const rows = L.fillMonthly(
    ['2026-01', '2026-02', '2026-03'],
    [{ _id: '2026-01', collected: 1500.5, count: 2 }, { _id: '2026-03', collected: 400, count: 1 }],
    [{ _id: '2026-01', billed: 2000, billedCollected: 1500 }, { _id: '2026-02', billed: 1000, billedCollected: 0 }]
  );
  assert.equal(rows.length, 3);
  assert.deepEqual(rows[0], { month: '2026-01', collected: 1500.5, payments: 2, billed: 2000, billedCollected: 1500, collectionRate: 75 });
  assert.deepEqual(rows[1], { month: '2026-02', collected: 0, payments: 0, billed: 1000, billedCollected: 0, collectionRate: 0 });
  assert.deepEqual(rows[2], { month: '2026-03', collected: 400, payments: 1, billed: 0, billedCollected: 0, collectionRate: null });
});

test('countMap includes every key, even with no data', () => {
  assert.deepEqual(L.countMap([{ _id: 'open', count: 3 }], ['open', 'closed']), { open: 3, closed: 0 });
  assert.deepEqual(L.countMap([], ['a']), { a: 0 });
});

test('CSV escaping, formula neutralising, BOM and line endings', () => {
  assert.equal(L.csvCell('plain'), 'plain');
  assert.equal(L.csvCell('a,b'), '"a,b"');
  assert.equal(L.csvCell('say "hi"'), '"say ""hi"""');
  assert.equal(L.csvCell('line1\nline2'), '"line1\nline2"');
  assert.equal(L.csvCell('=SUM(A1:A9)'), "'=SUM(A1:A9)");
  assert.equal(L.csvCell('+1 555'), "'+1 555");
  assert.equal(L.csvCell('@cmd'), "'@cmd");
  assert.equal(L.csvCell(-50), '-50'); // real negative numbers are left alone
  assert.equal(L.csvCell(null), '');
  assert.equal(L.csvCell(0), '0');

  const csv = L.toCsv(
    [{ label: 'Name', value: (r) => r.name }, { label: 'Amount', value: (r) => r.amount }],
    [{ name: 'Zoë, Jr.', amount: 10.5 }, { name: '=evil()', amount: 0 }]
  );
  assert.ok(csv.startsWith('\uFEFFName,Amount\r\n'));
  assert.ok(csv.includes('"Zoë, Jr.",10.5\r\n'));
  assert.ok(csv.includes("'=evil(),0\r\n"));
  assert.ok(csv.endsWith('\r\n'));
});
