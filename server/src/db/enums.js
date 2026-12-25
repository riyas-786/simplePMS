// The allowed values for every "pick one" field. They match the CHECK rules in db/schema.sql.
module.exports = {
  ROLES: ['admin', 'manager', 'accountant', 'tenant', 'maintenance'],
  PROPERTY_TYPES: ['residential', 'commercial', 'mixed'],
  UNIT_STATUSES: ['vacant', 'occupied', 'maintenance'],
  ID_TYPES: ['national_id', 'passport', 'other'],
  RENT_PERIODS: ['daily', 'monthly', 'yearly'],
  LEASE_STATUSES: ['draft', 'active', 'expired', 'terminated'],
  LEASE_FREQUENCIES: ['monthly', 'quarterly', 'semiannual', 'annual'],
  INVOICE_TYPES: ['rent', 'deposit', 'adhoc'],
  INVOICE_STATUSES: ['open', 'partially_paid', 'paid', 'void'],
  LINE_TYPES: ['rent', 'deposit', 'late_fee', 'utility', 'maintenance', 'discount', 'other'],
  PAYMENT_METHODS: ['cash', 'bank_transfer', 'cheque', 'card', 'online', 'other'],
  PAYMENT_STATUSES: ['completed', 'reversed'],
  MAINTENANCE_CATEGORIES: ['plumbing', 'electrical', 'hvac', 'appliance', 'structural', 'pest_control', 'cleaning', 'locks_keys', 'other'],
  MAINTENANCE_PRIORITIES: ['low', 'medium', 'high', 'urgent'],
  MAINTENANCE_STATUSES: ['open', 'assigned', 'in_progress', 'on_hold', 'resolved', 'closed', 'cancelled'],
  ATTACHMENT_OWNER_TYPES: ['maintenance', 'lease', 'tenant'],
};
