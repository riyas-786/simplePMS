const asyncHandler = require('../../utils/asyncHandler');
const service = require('./invoices.service');

exports.list = asyncHandler(async (req, res) => res.json(await service.list(req.query)));
exports.mine = asyncHandler(async (req, res) => res.json(await service.mine(req.user, req.query)));
exports.get = asyncHandler(async (req, res) => res.json(await service.getById(req.params.id, req.user)));
exports.create = asyncHandler(async (req, res) =>
  res.status(201).json(await service.createAdhoc(req.body, req.user))
);
exports.update = asyncHandler(async (req, res) =>
  res.json(await service.update(req.params.id, req.body))
);
exports.void = asyncHandler(async (req, res) =>
  res.json(await service.voidInvoice(req.params.id, req.body.reason, req.user))
);
exports.remind = asyncHandler(async (req, res) => res.json(await require('../reminders/reminders.service').remindOne(req.params.id)));
exports.whatsapp = asyncHandler(async (req, res) => res.json(await require('../reminders/reminders.service').whatsappFor(req.params.id)));
exports.generate = asyncHandler(async (req, res) => res.json(await service.generate(req.body)));
