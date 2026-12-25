const { z } = require('zod');
const { MAINTENANCE_CATEGORIES: CATEGORIES, MAINTENANCE_PRIORITIES: PRIORITIES, MAINTENANCE_STATUSES: STATUSES } = require('../../db/enums');
const { uuid: objectId } = require('../../utils/validators');
const money = z
  .number()
  .min(0)
  .refine((a) => Math.abs(a * 100 - Math.round(a * 100)) < 1e-6, { message: 'at most 2 decimals' });

const photo = z.object({ url: z.string().url(), caption: z.string().max(200).optional() });

const create = z.object({
  title: z.string().min(3).max(150),
  description: z.string().min(1).max(4000),
  category: z.enum(CATEGORIES).default('other'),
  priority: z.enum(PRIORITIES).default('medium'),
  // Tenants: `unit` is only needed if they have several active leases.
  // Staff: give a `unit` (tenant is filled in from its active lease) or just a `property` for common areas.
  property: objectId.optional(),
  unit: objectId.optional(),
  tenant: objectId.optional(),
  permissionToEnter: z.boolean().default(false),
  accessNotes: z.string().max(500).optional(),
  photos: z.array(photo).max(10).optional(),
});

const update = z
  .object({
    title: z.string().min(3).max(150),
    description: z.string().min(1).max(4000),
    category: z.enum(CATEGORIES),
    priority: z.enum(PRIORITIES),
    scheduledFor: z.coerce.date(),
    estimatedCost: money,
    actualCost: money,
    resolutionNotes: z.string().max(2000),
    permissionToEnter: z.boolean(),
    accessNotes: z.string().max(500),
    photos: z.array(photo).max(10),
  })
  .partial()
  .refine((d) => Object.keys(d).length > 0, { message: 'Nothing to update' });

const assign = z.object({
  assignedTo: objectId,
  scheduledFor: z.coerce.date().optional(),
  note: z.string().max(500).optional(),
});

const status = z.object({
  status: z.enum(STATUSES),
  note: z.string().max(1000).optional(),
  actualCost: money.optional(),
  resolutionNotes: z.string().max(2000).optional(),
});

const comment = z.object({
  message: z.string().min(1).max(2000),
  internal: z.boolean().optional(),
});

const chargeTenant = z.object({
  amount: money.refine((a) => a > 0, { message: 'amount must be greater than 0' }).optional(),
  description: z.string().min(1).max(200).optional(),
  dueDate: z.coerce.date().optional(),
});

const list = z.object({
  page: z.coerce.number().optional(),
  limit: z.coerce.number().optional(),
  property: objectId.optional(),
  unit: objectId.optional(),
  tenant: objectId.optional(),
  assignedTo: objectId.optional(),
  status: z.enum(STATUSES).optional(),
  priority: z.enum(PRIORITIES).optional(),
  category: z.enum(CATEGORIES).optional(),
  open: z.enum(['true', 'false']).optional(),
  unassigned: z.enum(['true', 'false']).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  search: z.string().optional(),
  sort: z.enum(['newest', 'oldest', 'priority']).optional(),
});

const mine = z.object({
  page: z.coerce.number().optional(),
  limit: z.coerce.number().optional(),
  status: z.enum(STATUSES).optional(),
});

const idParam = z.object({ id: objectId });

module.exports = { create, update, assign, status, comment, chargeTenant, list, mine, idParam };
