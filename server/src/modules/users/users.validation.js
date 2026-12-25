const { z } = require('zod');
const { ROLES } = require('../../db/enums');
const { uuid } = require('../../utils/validators');

const create = z.object({
  name: z.string().min(1).max(100),
  email: z.string().email(),
  phone: z.string().max(30).optional(),
  role: z.enum(ROLES),
  password: z.string().min(8, 'Password must be at least 8 characters'),
});

const update = z
  .object({
    name: z.string().min(1).max(100),
    phone: z.string().max(30),
    role: z.enum(ROLES),
    isActive: z.boolean(),
    password: z.string().min(8),
  })
  .partial();

const list = z.object({
  page: z.coerce.number().optional(),
  limit: z.coerce.number().optional(),
  role: z.enum(ROLES).optional(),
  search: z.string().optional(),
  isActive: z.enum(['true', 'false']).optional(),
});

const idParam = z.object({ id: uuid });

module.exports = { create, update, list, idParam };
