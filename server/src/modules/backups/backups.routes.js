const router = require('express').Router();
const { authenticate, authorize } = require('../../middleware/auth');
const ctrl = require('./backups.controller');

// Backups contain everything, including the other people's details: administrators only.
router.use(authenticate, authorize('admin'));

router.get('/', ctrl.list);
router.post('/', ctrl.create);
router.get('/:name/download', ctrl.download);
router.delete('/:name', ctrl.remove);

module.exports = router;
