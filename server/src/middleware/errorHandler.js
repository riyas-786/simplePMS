const ApiError = require('../utils/ApiError');

// Plain-words messages for the database rules people are most likely to hit.
const FRIENDLY_DUPLICATES = {
  users_email_key: 'A user with this email already exists',
  units_property_id_unit_number_key: 'This property already has a unit with that number',
  tenants_email_uq: 'A tenant with this email already exists',
  tenants_user_uq: 'That user account is already linked to another tenant',
  leases_one_active_per_unit: 'This unit already has an active lease',
  invoices_invoice_number_key: 'That invoice number is already used',
  invoices_generation_key_uq: 'This invoice was already created',
  payments_receipt_number_key: 'That receipt number is already used',
  maintenance_requests_request_number_key: 'That request number is already used',
};

function notFound(req, res, next) {
  next(ApiError.notFound(`Route not found: ${req.method} ${req.originalUrl}`));
}

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  let status = err.status || 500;
  let message = err.message || 'Internal server error';
  let details = err.details;

  if (err.name === 'ValidationError' && err.errors) {
    status = 400;
    message = 'Validation failed';
    details = Object.values(err.errors).map((e) => ({ field: e.path, message: e.message }));
  } else if (err.name === 'CastError') {
    status = 400;
    message = `Invalid ${err.path}`;
  } else if (err.name === 'VersionError') {
    status = 409;
    message = 'This record was changed by someone else. Reload and try again.';
  } else if (err.code === 11000) {
    status = 409;
    message = `Duplicate value for: ${Object.keys(err.keyPattern || {}).join(', ')}`;
  } else if (err.code === '23505') {
    // PostgreSQL: a value that must be unique is already used
    status = 409;
    message = FRIENDLY_DUPLICATES[err.constraint] || 'That value is already used by another record';
  } else if (err.code === '23503') {
    // PostgreSQL: the record is linked to others (or points at one that does not exist)
    status = 409;
    message = 'This record is linked to other records, so the change was refused';
  } else if (err.code === '23514' || err.code === '23502') {
    // PostgreSQL: a value broke one of the database rules
    status = 400;
    message = 'A value is not allowed' + (err.constraint ? ` (${err.constraint})` : err.column ? ` (${err.column})` : '');
  } else if (['22P02', '22003', '22007', '22008'].includes(err.code)) {
    // PostgreSQL: not a valid id, number or date
    status = 400;
    message = 'A value has the wrong format';
  }

  if (status >= 500) {
    console.error(err);
    if (process.env.NODE_ENV === 'production') message = 'Internal server error';
  }

  res.status(status).json({ error: { message, details } });
}

module.exports = { notFound, errorHandler };
