const asyncHandler = require('../../utils/asyncHandler');
const service = require('./reminders.service');

exports.status = asyncHandler(async (req, res) => res.json(await service.status()));
exports.test = asyncHandler(async (req, res) => {
  const to = (req.body && req.body.to) || req.user.email;
  await service.sendTest(String(to || '').trim());
  res.json({ ok: true, to });
});
exports.run = asyncHandler(async (req, res) => res.json(await service.runReminders()));
