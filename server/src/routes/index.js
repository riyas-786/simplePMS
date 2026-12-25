const router = require('express').Router();

router.get('/health', (req, res) => res.json({ status: 'ok', time: new Date().toISOString() }));

router.use('/auth', require('../modules/auth/auth.routes'));
router.use('/users', require('../modules/users/users.routes'));
router.use('/settings', require('../modules/settings/settings.routes'));
router.use('/properties', require('../modules/properties/properties.routes'));
router.use('/units', require('../modules/units/units.routes'));
router.use('/tenants', require('../modules/tenants/tenants.routes'));
router.use('/leases', require('../modules/leases/leases.routes'));
router.use('/invoices', require('../modules/invoices/invoices.routes'));
router.use('/payments', require('../modules/payments/payments.routes'));
router.use('/maintenance', require('../modules/maintenance/maintenance.routes'));
router.use('/attachments', require('../modules/attachments/attachments.routes'));
router.use('/reminders', require('../modules/reminders/reminders.routes'));
router.use('/import', require('../modules/import/import.routes'));
router.use('/reports', require('../modules/reports/reports.routes'));

router.use('/backups', require('../modules/backups/backups.routes'));

module.exports = router;
