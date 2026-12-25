const express = require('express');
const validate = require('../../middleware/validate');
const { authenticate } = require('../../middleware/auth');
const ApiError = require('../../utils/ApiError');
const { MAX_BYTES } = require('../../utils/fileType');
const ctrl = require('./attachments.controller');
const v = require('./attachments.validation');

const router = express.Router();
router.use(authenticate); // before anything is read from the request, so strangers cannot send big files

// Reads the raw bytes of the file, and says so in plain words if it is too big.
const rawFile = (req, res, next) =>
  express.raw({ type: () => true, limit: MAX_BYTES })(req, res, (err) => {
    if (err && err.type === 'entity.too.large') {
      return next(new ApiError(413, `The file is too big. The limit is ${MAX_BYTES / 1024 / 1024} MB.`));
    }
    next(err);
  });

router.get('/', validate({ query: v.owner }), ctrl.list);
router.post('/', rawFile, validate({ query: v.upload }), ctrl.upload);
router.get('/:id/file', validate({ params: v.idParam }), ctrl.file);
router.delete('/:id', validate({ params: v.idParam }), ctrl.remove);

module.exports = router;
