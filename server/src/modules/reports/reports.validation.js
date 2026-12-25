const { z } = require('zod');

const { uuid: objectId } = require('../../utils/validators');
const format = z.enum(['json', 'csv']).optional();

const occupancy = z.object({ property: objectId.optional() });

const rentRoll = z.object({ property: objectId.optional(), format });

const income = z.object({
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  groupBy: z.enum(['month', 'property', 'method']).optional(),
  format,
});

const aging = z.object({
  limit: z.coerce.number().int().min(1).max(200).optional(),
  format,
});

const maintenance = z.object({
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
});

module.exports = { occupancy, rentRoll, income, aging, maintenance };
