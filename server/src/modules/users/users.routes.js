const router = require('express').Router();
const validate = require('../../middleware/validate');
const { authenticate, authorize } = require('../../middleware/auth');
const ctrl = require('./users.controller');
const v = require('./users.validation');

router.use(authenticate, authorize('admin'));

router.get('/', validate({ query: v.list }), ctrl.list);
router.post('/', validate({ body: v.create }), ctrl.create);
router.get('/:id', validate({ params: v.idParam }), ctrl.get);
router.patch('/:id', validate({ params: v.idParam, body: v.update }), ctrl.update);
router.delete('/:id', validate({ params: v.idParam }), ctrl.deactivate); // soft delete

module.exports = router;
