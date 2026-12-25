const router = require('express').Router();
const { z } = require('zod');
const validate = require('../../middleware/validate');
const { authenticate, authorize } = require('../../middleware/auth');
const ctrl = require('./reminders.controller');

router.use(authenticate, authorize('admin'));

router.get('/status', ctrl.status);
router.post('/test', validate({ body: z.object({ to: z.string().max(200).optional() }) }), ctrl.test);
router.post('/run', ctrl.run);

module.exports = router;
