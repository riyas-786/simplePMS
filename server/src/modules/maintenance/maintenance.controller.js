const asyncHandler = require('../../utils/asyncHandler');
const service = require('./maintenance.service');

exports.list = asyncHandler(async (req, res) => res.json(await service.list(req.query, req.user)));
exports.assignees = asyncHandler(async (req, res) => res.json(await service.assignees()));
exports.mine = asyncHandler(async (req, res) => res.json(await service.mine(req.user, req.query)));
exports.get = asyncHandler(async (req, res) => res.json(await service.getById(req.params.id, req.user)));
exports.create = asyncHandler(async (req, res) =>
  res.status(201).json(await service.create(req.body, req.user))
);
exports.update = asyncHandler(async (req, res) =>
  res.json(await service.update(req.params.id, req.body, req.user))
);
exports.assign = asyncHandler(async (req, res) =>
  res.json(await service.assign(req.params.id, req.body, req.user))
);
exports.status = asyncHandler(async (req, res) =>
  res.json(await service.changeStatus(req.params.id, req.body, req.user))
);
exports.comment = asyncHandler(async (req, res) =>
  res.status(201).json(await service.addComment(req.params.id, req.body, req.user))
);
exports.chargeTenant = asyncHandler(async (req, res) =>
  res.json(await service.chargeTenant(req.params.id, req.body, req.user))
);
