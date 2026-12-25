const asyncHandler = require('../../utils/asyncHandler');
const service = require('./users.service');

exports.list = asyncHandler(async (req, res) => res.json(await service.list(req.query)));
exports.get = asyncHandler(async (req, res) => res.json(await service.getById(req.params.id)));
exports.create = asyncHandler(async (req, res) => res.status(201).json(await service.create(req.body)));
exports.update = asyncHandler(async (req, res) =>
  res.json(await service.update(req.params.id, req.body, req.user))
);
exports.deactivate = asyncHandler(async (req, res) => {
  await service.deactivate(req.params.id, req.user);
  res.status(204).end();
});
