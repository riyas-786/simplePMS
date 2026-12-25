const router = require('express').Router();
const rateLimit = require('express-rate-limit');
const validate = require('../../middleware/validate');
const { authenticate } = require('../../middleware/auth');
const ctrl = require('./auth.controller');
const v = require('./auth.validation');

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: { message: 'Too many login attempts, try again later' } },
});

router.post('/login', loginLimiter, validate({ body: v.login }), ctrl.login);
router.post('/refresh', ctrl.refresh);
router.post('/logout', ctrl.logout);
router.get('/me', authenticate, ctrl.me);
router.post('/change-password', authenticate, validate({ body: v.changePassword }), ctrl.changePassword);

module.exports = router;
