const asyncHandler = require('../../utils/asyncHandler');
const service = require('./settings.service');

exports.get = asyncHandler(async (req, res) => res.json(await service.getSettings()));
// Company name and currency: safe for every signed-in role (tenants and maintenance staff need the currency to show amounts).
exports.getPublic = asyncHandler(async (req, res) => {
  const settings = await service.getSettings();
  res.json({ companyName: settings.companyName, currency: settings.currency });
});
exports.update = asyncHandler(async (req, res) => res.json(await service.update(req.body)));
