const router = require('express').Router();
const validate = require('../../middleware/validate');
const { authenticate, authorize } = require('../../middleware/auth');
const ctrl = require('./tenants.controller');
const v = require('./tenants.validation');

router.use(authenticate);

router.get('/', authorize('admin', 'manager', 'accountant'), validate({ query: v.list }), ctrl.list);
router.get('/:id', authorize('admin', 'manager', 'accountant'), validate({ params: v.idParam }), ctrl.get);
router.post('/', authorize('admin', 'manager'), validate({ body: v.create }), ctrl.create);
router.patch('/:id', authorize('admin', 'manager'), validate({ params: v.idParam, body: v.update }), ctrl.update);
router.delete('/:id', authorize('admin'), validate({ params: v.idParam }), ctrl.remove);

module.exports = router;
