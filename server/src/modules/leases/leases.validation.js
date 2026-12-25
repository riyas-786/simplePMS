const { z } = require('zod');
const { LEASE_STATUSES: STATUSES, LEASE_FREQUENCIES: FREQUENCIES, RENT_PERIODS } = require('../../db/enums');
const { uuid: objectId } = require('../../utils/validators');

// Dates are sent as "YYYY-MM-DD" and stored as UTC midnight.
const documentItem = z.object({ name: z.string().min(1), url: z.string().url() });

const fields = {
  tenant: objectId,
  startDate: z.coerce.date(),
  endDate: z.coerce.date(),
  rentAmount: z.number().min(0),
  rentPeriod: z.enum(RENT_PERIODS),
  depositAmount: z.number().min(0),
  paymentFrequency: z.enum(FREQUENCIES),
  dueDay: z.number().int().min(1).max(28),
  documents: z.array(documentItem),
  notes: z.string().max(2000),
};

const create = z
  .object({
    unit: objectId,
    tenant: fields.tenant,
    startDate: fields.startDate,
    endDate: fields.endDate,
    // rentAmount / depositAmount default to the unit's values when omitted
    rentAmount: fields.rentAmount.optional(),
    rentPeriod: fields.rentPeriod.optional(),
    depositAmount: fields.depositAmount.optional(),
    paymentFrequency: fields.paymentFrequency.optional(),
    dueDay: fields.dueDay.optional(),
    documents: fields.documents.optional(),
    notes: fields.notes.optional(),
  })
  .refine((d) => d.endDate > d.startDate, { message: 'endDate must be after startDate', path: ['endDate'] });

const update = z.object(fields).partial();

const terminate = z.object({
  terminationDate: z.coerce.date().optional(),
  reason: z.string().max(500).optional(),
});

const renew = z.object({
  newEndDate: z.coerce.date(),
  newRentAmount: z.number().min(0).optional(),
});

const list = z.object({
  page: z.coerce.number().optional(),
  limit: z.coerce.number().optional(),
  unit: objectId.optional(),
  tenant: objectId.optional(),
  status: z.enum(STATUSES).optional(),
  expiringInDays: z.coerce.number().int().min(1).max(365).optional(),
});

const idParam = z.object({ id: objectId });

module.exports = { create, update, terminate, renew, list, idParam };
