const { z } = require('zod');
const { INVOICE_STATUSES: STATUSES, INVOICE_TYPES: TYPES, LINE_TYPES } = require('../../db/enums');
const { uuid: objectId } = require('../../utils/validators');

const lineItem = z
  .object({
    description: z.string().min(1).max(200),
    type: z.enum(LINE_TYPES).default('other'),
    amount: z.number(),
  })
  .refine((i) => (i.type === 'discount' ? i.amount < 0 : i.amount > 0), {
    message: 'discount amounts must be negative; all other amounts must be positive',
    path: ['amount'],
  });

const createAdhoc = z
  .object({
    lease: objectId,
    lineItems: z.array(lineItem).min(1).max(30),
    dueDate: z.coerce.date(),
    periodStart: z.coerce.date().optional(),
    periodEnd: z.coerce.date().optional(),
    notes: z.string().max(1000).optional(),
  })
  .refine((d) => !(d.periodStart && d.periodEnd) || d.periodEnd >= d.periodStart, {
    message: 'periodEnd cannot be before periodStart',
    path: ['periodEnd'],
  });

const update = z
  .object({
    dueDate: z.coerce.date(),
    notes: z.string().max(1000),
    lineItems: z.array(lineItem).min(1).max(30),
  })
  .partial()
  .refine((d) => Object.keys(d).length > 0, { message: 'Nothing to update' });

const voidInvoice = z.object({ reason: z.string().min(1).max(500) });

const generate = z.object({ lease: objectId.optional() });

const list = z.object({
  page: z.coerce.number().optional(),
  limit: z.coerce.number().optional(),
  lease: objectId.optional(),
  tenant: objectId.optional(),
  unit: objectId.optional(),
  status: z.enum(STATUSES).optional(),
  type: z.enum(TYPES).optional(),
  overdue: z.enum(['true', 'false']).optional(),
  dueFrom: z.coerce.date().optional(),
  dueTo: z.coerce.date().optional(),
  search: z.string().optional(),
});

const mine = z.object({
  page: z.coerce.number().optional(),
  limit: z.coerce.number().optional(),
});

const idParam = z.object({ id: objectId });

module.exports = { createAdhoc, update, voidInvoice, generate, list, mine, idParam };
