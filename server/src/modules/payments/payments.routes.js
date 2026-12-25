const router = require('express').Router();
const validate = require('../../middleware/validate');
const { authenticate, authorize } = require('../../middleware/auth');
const ctrl = require('./payments.controller');
const v = require('./payments.validation');

const finance = ['admin', 'manager', 'accountant'];

router.use(authenticate);

router.get('/mine', authorize('tenant'), validate({ query: v.mine }), ctrl.mine);

router.get('/', authorize(...finance), validate({ query: v.list }), ctrl.list);
router.get('/:id', authorize(...finance, 'tenant'), validate({ params: v.idParam }), ctrl.get);
router.post('/', authorize(...finance), validate({ body: v.record }), ctrl.record);
router.post('/:id/reverse', authorize('admin', 'accountant'), validate({ params: v.idParam, body: v.reverse }), ctrl.reverse);

module.exports = router;
