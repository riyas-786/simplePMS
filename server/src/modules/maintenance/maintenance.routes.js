const router = require('express').Router();
const validate = require('../../middleware/validate');
const { authenticate, authorize } = require('../../middleware/auth');
const ctrl = require('./maintenance.controller');
const v = require('./maintenance.validation');

const manage = ['admin', 'manager'];

router.use(authenticate);

// "/mine" must be declared before "/:id"
router.get('/mine', authorize('tenant'), validate({ query: v.mine }), ctrl.mine);

// People a request can be assigned to. Managers can't use /api/users (admin only), so they get this short list.
router.get('/assignees', authorize(...manage), ctrl.assignees);

router.get('/', authorize(...manage, 'accountant', 'maintenance'), validate({ query: v.list }), ctrl.list);
router.post('/', authorize(...manage, 'tenant'), validate({ body: v.create }), ctrl.create);

// Access to a single request is further scoped inside the service (own requests / assigned requests).
const everyone = [...manage, 'accountant', 'maintenance', 'tenant'];
router.get('/:id', authorize(...everyone), validate({ params: v.idParam }), ctrl.get);
router.patch('/:id', authorize(...manage, 'maintenance'), validate({ params: v.idParam, body: v.update }), ctrl.update);
router.post('/:id/assign', authorize(...manage), validate({ params: v.idParam, body: v.assign }), ctrl.assign);
router.post('/:id/status', authorize(...manage, 'maintenance', 'tenant'), validate({ params: v.idParam, body: v.status }), ctrl.status);
router.post('/:id/comments', authorize(...manage, 'maintenance', 'tenant'), validate({ params: v.idParam, body: v.comment }), ctrl.comment);
router.post('/:id/charge-tenant', authorize(...manage), validate({ params: v.idParam, body: v.chargeTenant }), ctrl.chargeTenant);

module.exports = router;
