const asyncHandler = require('../../utils/asyncHandler');
const ApiError = require('../../utils/ApiError');
const service = require('./attachments.service');

exports.list = asyncHandler(async (req, res) => {
  res.json(await service.list(req.user, req.query.ownerType, req.query.owner));
});

// The file arrives as the raw body of the request; its name comes in ?name=.
exports.upload = asyncHandler(async (req, res) => {
  if (!Buffer.isBuffer(req.body)) throw ApiError.badRequest('No file was received');
  const created = await service.upload(req.user, req.query.ownerType, req.query.owner, req.query.name, req.body);
  res.status(201).json(created);
});

exports.file = asyncHandler(async (req, res) => {
  const { doc, full } = await service.file(req.user, req.params.id);
  res.setHeader('Content-Type', doc.mimeType);
  res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(doc.originalName)}`);
  // Whatever is inside the file, the browser may show it but never run anything from it.
  res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, max-age=300');
  res.sendFile(full);
});

exports.remove = asyncHandler(async (req, res) => {
  await service.remove(req.user, req.params.id);
  res.status(204).end();
});
