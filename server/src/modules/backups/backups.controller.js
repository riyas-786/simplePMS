const archiver = require('archiver');
const asyncHandler = require('../../utils/asyncHandler');
const service = require('./backups.service');

exports.list = asyncHandler(async (req, res) => res.json(await service.list()));
exports.create = asyncHandler(async (req, res) => res.status(201).json(await service.create()));
exports.remove = asyncHandler(async (req, res) => {
  await service.remove(req.params.name);
  res.status(204).end();
});

// One zip with everything in it, for copying to a USB drive.
exports.download = asyncHandler(async (req, res) => {
  const folder = service.folderFor(req.params.name);
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename="${req.params.name}.zip"`);
  res.setHeader('Cache-Control', 'no-store');
  const zip = archiver('zip', { zlib: { level: 6 } });
  zip.on('error', (err) => {
    console.error('[backup] zip failed:', err);
    res.destroy(err);
  });
  zip.pipe(res);
  zip.directory(folder, req.params.name);
  await zip.finalize();
});
