const router = require('express').Router();
const validate = require('../../middleware/validate');
const { authenticate, authorize } = require('../../middleware/auth');
const ctrl = require('./invoices.controller');
const v = require('./invoices.validation');

const finance = ['admin', 'manager', 'accountant'];

router.use(authenticate);

// Fixed paths must be declared before "/:id"
router.get('/mine', authorize('tenant'), validate({ query: v.mine }), ctrl.mine);
router.post('/generate', authorize('admin', 'accountant'), validate({ body: v.generate }), ctrl.generate);

router.get('/', authorize(...finance), validate({ query: v.list }), ctrl.list);
router.get('/:id', authorize(...finance, 'tenant'), validate({ params: v.idParam }), ctrl.get);
router.post('/', authorize(...finance), validate({ body: v.createAdhoc }), ctrl.create);
router.patch('/:id', authorize(...finance), validate({ params: v.idParam, body: v.update }), ctrl.update);
router.post('/:id/remind', authorize(...finance), validate({ params: v.idParam }), ctrl.remind);
router.get('/:id/whatsapp', authorize(...finance), validate({ params: v.idParam }), ctrl.whatsapp);
router.post('/:id/void', authorize('admin', 'accountant'), validate({ params: v.idParam, body: v.voidInvoice }), ctrl.void);

module.exports = router;
