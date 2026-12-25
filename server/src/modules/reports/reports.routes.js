const router = require('express').Router();
const validate = require('../../middleware/validate');
const { authenticate, authorize } = require('../../middleware/auth');
const ctrl = require('./reports.controller');
const v = require('./reports.validation');

router.use(authenticate, authorize('admin', 'manager', 'accountant'));

router.get('/dashboard', ctrl.dashboard);
router.get('/occupancy', validate({ query: v.occupancy }), ctrl.occupancy);
router.get('/rent-roll', validate({ query: v.rentRoll }), ctrl.rentRoll);
router.get('/income', validate({ query: v.income }), ctrl.income);
router.get('/aging', validate({ query: v.aging }), ctrl.aging);
router.get('/maintenance', validate({ query: v.maintenance }), ctrl.maintenance);

module.exports = router;
