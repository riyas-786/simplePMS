const { z } = require('zod');
const { PAYMENT_METHODS: METHODS, PAYMENT_STATUSES: STATUSES } = require('../../db/enums');
const { uuid: objectId } = require('../../utils/validators');

const record = z.object({
  invoice: objectId,
  amount: z
    .number()
    .positive()
    .refine((a) => Math.abs(a * 100 - Math.round(a * 100)) < 1e-6, { message: 'amount can have at most 2 decimals' }),
  method: z.enum(METHODS),
  paidAt: z.coerce.date().optional(),
  reference: z.string().max(100).optional(),
  notes: z.string().max(500).optional(),
});

const reverse = z.object({ reason: z.string().min(1).max(500) });

const list = z.object({
  page: z.coerce.number().optional(),
  limit: z.coerce.number().optional(),
  invoice: objectId.optional(),
  lease: objectId.optional(),
  tenant: objectId.optional(),
  method: z.enum(METHODS).optional(),
  status: z.enum(STATUSES).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
});

const mine = z.object({
  page: z.coerce.number().optional(),
  limit: z.coerce.number().optional(),
});

const idParam = z.object({ id: objectId });

module.exports = { record, reverse, list, mine, idParam };
