const router = require('express').Router();
const express = require('express');
const { authenticate, authorize } = require('../../middleware/auth');
const ctrl = require('./import.controller');

// The spreadsheet arrives as plain CSV text.
const csvBody = (req, res, next) =>
  express.text({ type: () => true, limit: '2mb' })(req, res, (err) => {
    if (err && err.type === 'entity.too.large') return res.status(413).json({ message: 'The file is too big (2 MB limit). Split it into smaller files.' });
    return next(err);
  });

router.use(authenticate, authorize('admin', 'manager'));
router.get('/health', ctrl.health);
router.get('/:kind/template', ctrl.template);
router.post('/:kind', csvBody, ctrl.import);

module.exports = router;
