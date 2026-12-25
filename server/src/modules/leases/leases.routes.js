const router = require('express').Router();
const validate = require('../../middleware/validate');
const { authenticate, authorize } = require('../../middleware/auth');
const ctrl = require('./leases.controller');
const v = require('./leases.validation');

const manage = ['admin', 'manager'];

router.use(authenticate);

// "/mine" must be declared before "/:id"
router.get('/mine', authorize('tenant'), ctrl.mine);

router.get('/', authorize('admin', 'manager', 'accountant'), validate({ query: v.list }), ctrl.list);
router.get('/:id', authorize('admin', 'manager', 'accountant', 'tenant'), validate({ params: v.idParam }), ctrl.get);
router.post('/', authorize(...manage), validate({ body: v.create }), ctrl.create);
router.patch('/:id', authorize(...manage), validate({ params: v.idParam, body: v.update }), ctrl.update);
router.delete('/:id', authorize(...manage), validate({ params: v.idParam }), ctrl.remove);

router.post('/:id/activate', authorize(...manage), validate({ params: v.idParam }), ctrl.activate);
router.post('/:id/terminate', authorize(...manage), validate({ params: v.idParam, body: v.terminate }), ctrl.terminate);
router.post('/:id/renew', authorize(...manage), validate({ params: v.idParam, body: v.renew }), ctrl.renew);

module.exports = router;
