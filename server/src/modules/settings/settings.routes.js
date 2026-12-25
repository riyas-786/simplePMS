const router = require('express').Router();
const validate = require('../../middleware/validate');
const { authenticate, authorize } = require('../../middleware/auth');
const ctrl = require('./settings.controller');
const v = require('./settings.validation');

router.use(authenticate);

router.get('/public', ctrl.getPublic); // any signed-in user
router.get('/', authorize('admin', 'manager', 'accountant'), ctrl.get);
router.patch('/', authorize('admin'), validate({ body: v.update }), ctrl.update);

module.exports = router;
