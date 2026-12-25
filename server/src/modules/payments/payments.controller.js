const asyncHandler = require('../../utils/asyncHandler');
const service = require('./payments.service');

exports.list = asyncHandler(async (req, res) => res.json(await service.list(req.query)));
exports.mine = asyncHandler(async (req, res) => res.json(await service.mine(req.user, req.query)));
exports.get = asyncHandler(async (req, res) => res.json(await service.getById(req.params.id, req.user)));
exports.record = asyncHandler(async (req, res) =>
  res.status(201).json(await service.record(req.body, req.user))
);
exports.reverse = asyncHandler(async (req, res) =>
  res.json(await service.reverse(req.params.id, req.body.reason, req.user))
);
