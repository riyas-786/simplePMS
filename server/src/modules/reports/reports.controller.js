const asyncHandler = require('../../utils/asyncHandler');
const { isoDate } = require('../../utils/dates');
const service = require('./reports.service');
const csv = require('./reports.csv');

function sendCsv(res, name, text) {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${name}-${isoDate(new Date())}.csv"`);
  res.send(text);
}

exports.dashboard = asyncHandler(async (req, res) => res.json(await service.dashboard()));
exports.occupancy = asyncHandler(async (req, res) => res.json(await service.occupancy(req.query)));
exports.maintenance = asyncHandler(async (req, res) => res.json(await service.maintenance(req.query)));

exports.rentRoll = asyncHandler(async (req, res) => {
  const data = await service.rentRoll(req.query);
  if (req.query.format === 'csv') return sendCsv(res, 'rent-roll', csv.rentRoll(data));
  return res.json(data);
});

exports.income = asyncHandler(async (req, res) => {
  const data = await service.income(req.query);
  if (req.query.format === 'csv') return sendCsv(res, `income-by-${data.groupBy}`, csv.income(data));
  return res.json(data);
});

exports.aging = asyncHandler(async (req, res) => {
  const data = await service.aging(req.query);
  if (req.query.format === 'csv') return sendCsv(res, 'receivables-aging', csv.aging(data));
  const { rows, ...summary } = data; // invoice-level rows are for the CSV only
  return res.json(summary);
});
