const { z } = require('zod');
const { PROPERTY_TYPES: TYPES } = require('../../db/enums');
const { uuid: objectId } = require('../../utils/validators');

const address = z.object({
  line1: z.string().min(1),
  line2: z.string().optional(),
  city: z.string().min(1),
  state: z.string().optional(),
  country: z.string().min(1),
  postalCode: z.string().optional(),
});

const create = z.object({
  name: z.string().min(1).max(150),
  type: z.enum(TYPES).default('residential'),
  address,
  description: z.string().max(2000).optional(),
  amenities: z.array(z.string()).optional(),
  photos: z.array(z.string().url()).optional(),
  manager: objectId.optional(),
});

// No defaults on update: omit `type` and it stays unchanged.
const update = z
  .object({
    name: z.string().min(1).max(150),
    type: z.enum(TYPES),
    address,
    description: z.string().max(2000),
    amenities: z.array(z.string()),
    photos: z.array(z.string().url()),
    manager: objectId.nullable(), // null removes the manager
    isActive: z.boolean(),
  })
  .partial();

const list = z.object({
  page: z.coerce.number().optional(),
  limit: z.coerce.number().optional(),
  type: z.enum(TYPES).optional(),
  search: z.string().optional(),
  isActive: z.enum(['true', 'false']).optional(),
});

const idParam = z.object({ id: objectId });

module.exports = { create, update, list, idParam };
