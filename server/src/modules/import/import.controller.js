const asyncHandler = require('../../utils/asyncHandler');
const ApiError = require('../../utils/ApiError');
const service = require('./import.service');
const health = require('./health');

const textBody = (req) => {
  if (typeof req.body !== 'string' || !req.body.trim()) throw ApiError.badRequest('No file was received.');
  return req.body;
};

exports.template = asyncHandler(async (req, res) => res.json(service.templateFor(req.params.kind)));
// ?dryRun=true only checks; without it the rows are saved.
exports.import = asyncHandler(async (req, res) => {
  const text = textBody(req);
  if (req.query.dryRun === 'true') return res.json(service.strip(await service.analyse(req.params.kind, text)));
  return res.status(201).json(await service.run(req.params.kind, text, req.user));
});
exports.health = asyncHandler(async (req, res) => res.json(await health.check()));
