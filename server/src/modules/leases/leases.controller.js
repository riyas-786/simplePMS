const asyncHandler = require('../../utils/asyncHandler');
const service = require('./leases.service');

exports.list = asyncHandler(async (req, res) => res.json(await service.list(req.query)));
exports.mine = asyncHandler(async (req, res) => res.json(await service.mine(req.user)));
exports.get = asyncHandler(async (req, res) => res.json(await service.getById(req.params.id, req.user)));
exports.create = asyncHandler(async (req, res) =>
  res.status(201).json(await service.create(req.body, req.user))
);
exports.update = asyncHandler(async (req, res) =>
  res.json(await service.update(req.params.id, req.body))
);
exports.remove = asyncHandler(async (req, res) => {
  await service.remove(req.params.id);
  res.status(204).end();
});
exports.activate = asyncHandler(async (req, res) => res.json(await service.activate(req.params.id)));
exports.terminate = asyncHandler(async (req, res) =>
  res.json(await service.terminate(req.params.id, req.body))
);
exports.renew = asyncHandler(async (req, res) =>
  res.json(await service.renew(req.params.id, req.body, req.user))
);
